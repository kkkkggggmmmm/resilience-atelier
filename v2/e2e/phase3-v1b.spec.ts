// Task 22 (Phase 3): Real-browser E2E verification for V1 all 10 cases (V1a + V1b),
// catalog filters, safety-first TIER_3 flows on C-06 and C-10, C-07/C-09 diagrams & sister apps,
// and 390px / 320px + 200% text zero horizontal overflow.
import { expect, test, type Page } from "@playwright/test";

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `horizontal overflow on ${label} (${String(scrollWidth)} > ${String(innerWidth)})`).toBeLessThanOrEqual(
    innerWidth,
  );
}

test.describe("Phase 3 E2E: V1 10-case catalog, V1b safety-first flows (C-06, C-10), diagrams & responsive 320px/200%", () => {
  test("lists all 10 V1 cases, filters cleanly, and stays overflow-free at 390px and 320px (200% text)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();

    await expect(page.getByRole("heading", { level: 2, name: /V1 代表 10 症例/u })).toBeVisible();
    for (const id of ["C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10"]) {
      await expect(page.getByRole("button", { name: new RegExp(id, "u") })).toBeVisible();
    }
    await assertNoHorizontalOverflow(page, "390px 10-case catalog");

    const filterGroup = page.getByRole("group", { name: "症例の絞り込み" });
    await filterGroup.getByRole("button", { name: /安全・基準軸最優先/u }).click();
    await expect(page.getByRole("button", { name: /C-03/u })).toBeVisible();
    await expect(page.getByRole("button", { name: /C-06/u })).toBeVisible();
    await expect(page.getByRole("button", { name: /C-10/u })).toBeVisible();
    await expect(page.getByRole("button", { name: /C-01/u })).toHaveCount(0);

    await filterGroup.getByRole("button", { name: /V1b/u }).click();
    await expect(page.getByRole("button", { name: /C-06/u })).toBeVisible();
    await expect(page.getByRole("button", { name: /C-10/u })).toBeVisible();
    await expect(page.getByRole("button", { name: /C-05/u })).toHaveCount(0);

    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await assertNoHorizontalOverflow(page, "320px 200% 10-case catalog & filters");
  });

  test("walks through V1b safety-first cases C-06 and C-10 with TIER_3 priority and zero overflow at 320px/200%", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();

    // C-06: organic/physical rule-out safety-first
    await page.getByRole("button", { name: /C-06/u }).click();
    await expect(page.getByText("安全・基準軸最優先").first()).toBeVisible();
    await expect(page.getByText("医学レビュー未実施（完全合成症例）")).toBeVisible();
    await page.getByRole("button", { name: /スキップして見立てへ進む/u }).click();
    await expect(page.getByRole("heading", { level: 2, name: /マルチレンズ見立て/u })).toBeFocused();
    await page.getByRole("button", { name: /5\. 構造化介入マップ/u }).click();
    await expect(page.getByText("だるさが続くときは、体の検査も相談する")).toBeVisible();
    await expect(page.getByText(/相談・安全のみ（TIER_3/u).first()).toBeVisible();

    // C-10: independent safety boundary
    await page.getByRole("button", { name: "症例一覧へ戻る" }).first().click();
    await page.getByRole("button", { name: /C-10/u }).click();
    await expect(page.getByText("安全・基準軸最優先").first()).toBeVisible();
    await page.getByRole("button", { name: /4\. 多視点カンファレンス/u }).click();
    await expect(page.getByText("固定ディベート（医学レビュー未実施）").first()).toBeVisible();
    await page.getByRole("button", { name: /5\. 構造化介入マップ/u }).click();
    await expect(page.getByText("ひとりで抱えない。連絡先を、すぐ出せる所に").first()).toBeVisible();

    // 320px + 200% font size check on C-10 intervention map & multi-lens
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await assertNoHorizontalOverflow(page, "320px 200% C-10 intervention map");
    await page.getByRole("button", { name: /3\. マルチレンズ見立て/u }).click();
    await assertNoHorizontalOverflow(page, "320px 200% C-10 lenses");
  });

  test("renders C-07 MI practice sister app label and C-09 interactive friction-energy SVG diagram", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto("/");
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();

    // C-07: MI practice label only (not linked)
    await page.getByRole("button", { name: /C-07/u }).click();
    await page.getByRole("button", { name: /5\. 構造化介入マップ/u }).click();
    await expect(page.getByText("MI practice")).toBeVisible();
    await expect(page.getByText("未稼働・参照ラベルのみ").first()).toBeVisible();

    // C-09: interactive friction-energy diagram
    await page.getByRole("button", { name: "症例一覧へ戻る" }).first().click();
    await page.getByRole("button", { name: /C-09/u }).click();
    await page.getByRole("button", { name: /スキップして見立てへ進む/u }).click();
    const tabpanel = page.getByRole("tabpanel");
    await tabpanel.getByRole("button", { name: /模式図を開く/u }).click();
    await expect(tabpanel.locator("svg")).toBeVisible();
    const narration = tabpanel.getByTestId("anim-narration-anim-friction-energy");
    const before = await narration.textContent();
    const slider = tabpanel.getByRole("slider").first();
    await slider.fill("2");
    await expect(narration).not.toHaveText(before ?? "");
  });
});
