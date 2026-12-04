// Task 16: Real-browser E2E tests for conference AI fallback when endpoint returns fabricated output,
// fails over the network, or exceeds the 8-second timeout.
import { expect, test } from "@playwright/test";

test.describe("Phase 2 E2E: conference verification gate & fallback in real browser", () => {
  test("discards fabricated AI output (invented factId and dose) and falls back to fixed debate", async ({ page }) => {
    await page.route("**/api/conference", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          turns: [
            {
              perspective: "symptom_pharma",
              statement: "セルトラリン 50mg を開始すべき（F99）。",
              factIds: ["F99"],
              evidenceLevel: "L1_GUIDELINE_RCT",
              falsificationCheck: "反応を見る。",
            },
            {
              perspective: "behavior_economics",
              statement: "確認は負の強化である（F01）。",
              factIds: ["F01"],
              evidenceLevel: "L3_WORKING_HYPOTHESIS",
              falsificationCheck: "止めても不安が上がらなければ見直す。",
            },
            {
              perspective: "dynamic_development",
              statement: "叱責が影響している（F07）。",
              factIds: ["F07"],
              evidenceLevel: "L4_INTERPRETIVE_FRAME",
              falsificationCheck: "叱責がなくても続けば見直す。",
            },
          ],
          tensions: ["対立点"],
          nextQuestions: ["次の問い"],
        }),
      });
    });

    await page.goto("/");
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();
    await page.getByRole("button", { name: /C-01/u }).click();
    await page.getByRole("button", { name: /4\. 多視点カンファレンス/u }).click();

    await page.getByRole("button", { name: "AI に別の視点を聞く" }).click();
    await expect(page.getByText(/出力検証ゲート.*破棄/u)).toBeVisible();
    await expect(page.getByText("セルトラリン")).toHaveCount(0);
    await expect(page.getByText("50mg")).toHaveCount(0);
    await expect(page.getByText("F99")).toHaveCount(0);
  });

  test("falls back to fixed debate on network disconnect and 8-second timeout", async ({ page }) => {
    await page.route("**/api/conference", async (route) => {
      await route.abort("failed");
    });

    await page.goto("/");
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();
    await page.getByRole("button", { name: /C-01/u }).click();
    await page.getByRole("button", { name: /4\. 多視点カンファレンス/u }).click();

    await page.getByRole("button", { name: "AI に別の視点を聞く" }).click();
    await expect(page.getByText(/通信できない状態のため/u)).toBeVisible();

    // Now test the real 8-second client timeout
    await page.unroute("**/api/conference");
    await page.route("**/api/conference", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 9_500));
      await route.abort("timedout").catch(() => undefined);
    });

    await page.getByRole("button", { name: "AI に別の視点を聞く" }).click();
    await expect(page.getByText(/応答が 8 秒を超えたため/u)).toBeVisible({ timeout: 12_000 });
  });
});
