// Task 16: Real-browser E2E tests against the built production bundle (default: no external AI endpoint).
// Covers 390px, 320px, 200% text size, keyboard navigation, prefers-reduced-motion, dark-mode print,
// support screen 119/110 single-line stability, and full V1a clinician 5-step flow.
import { expect, test, type Page } from "@playwright/test";

async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth, `horizontal overflow on ${contextLabel} (${String(scrollWidth)} > ${String(innerWidth)})`).toBeLessThanOrEqual(
    innerWidth,
  );
}

test.describe("Phase 2 E2E: responsive layout, 200% text, keyboard, reduced-motion, print & offline default", () => {
  test("stays overflow-free at 390px and 320px (including 200% text) across patient, support 119/110, and clinician V1a 5-step flow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await assertNoHorizontalOverflow(page, "390px patient home");

    // Support screen: 119 and 110 stay on 1 line
    await page.getByRole("button", { name: "支援先", exact: true }).click();
    await assertNoHorizontalOverflow(page, "390px support");
    for (const number of ["119", "110"]) {
      const link = page.getByRole("link", { name: new RegExp(`^${number} `, "u") });
      const box = await link.boundingBox();
      expect(box).not.toBeNull();
      const rects = await link.evaluate((el) => el.getClientRects().length);
      expect(rects).toBe(1);
    }

    // Clinician V1a flow at 390px
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();
    await assertNoHorizontalOverflow(page, "390px clinician catalog");
    await page.getByRole("button", { name: /C-01/u }).click();
    await assertNoHorizontalOverflow(page, "390px C-01 brief");

    await page.getByRole("button", { name: /任意セルフチェックへ進む/u }).click();
    await assertNoHorizontalOverflow(page, "390px C-01 self-check");

    await page.getByRole("button", { name: /見立てワークスペースへ進む/u }).click();
    await assertNoHorizontalOverflow(page, "390px C-01 lenses");

    // Open contextual SVG diagram
    const tabpanel = page.getByRole("tabpanel");
    await page.getByRole("tab", { name: /第2層/u }).click();
    await tabpanel.getByRole("button", { name: /模式図を開く/u }).click();
    await expect(tabpanel.locator("svg")).toBeVisible();
    await assertNoHorizontalOverflow(page, "390px C-01 diagram");

    // Conference (offline / no endpoint -> fixed debate)
    await page.getByRole("button", { name: /多視点カンファレンスへ進む/u }).click();
    await expect(page.getByText("固定ディベート（医学レビュー未実施）").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /AI に別の視点を聞く/u })).toHaveCount(0);
    await assertNoHorizontalOverflow(page, "390px C-01 conference");

    // Intervention map
    await page.getByRole("button", { name: /構造化介入マップへ進む/u }).click();
    await assertNoHorizontalOverflow(page, "390px C-01 intervention map");

    // 320px + 200% font size check across intervention map, lenses + diagram, and support
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await assertNoHorizontalOverflow(page, "320px 200% intervention map");
    await page.getByRole("button", { name: /3\. マルチレンズ見立て/u }).click();
    await assertNoHorizontalOverflow(page, "320px 200% lenses");
    await page.getByRole("tab", { name: /第2層/u }).click();
    await page.getByRole("tabpanel").getByRole("button", { name: /模式図を開く/u }).click();
    await assertNoHorizontalOverflow(page, "320px 200% diagram");
    // 背の低い画面では、右下にも同じ「支援先」が出る（B-6）。ここではヘッダーの方を押す
    await page.locator(".app-header").getByRole("button", { name: "支援先", exact: true }).click();
    await assertNoHorizontalOverflow(page, "320px 200% support");
  });

  test("supports keyboard-only navigation across 5-layer tabs and moves focus to headings on step changes", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();
    await page.getByRole("button", { name: /C-03/u }).click();
    await expect(page.getByText("安全・基準軸最優先").first()).toBeVisible();

    await page.getByRole("button", { name: /スキップして見立てへ進む/u }).click();
    await expect(page.getByRole("heading", { level: 2, name: /マルチレンズ見立て/u })).toBeFocused();

    const tab1 = page.getByRole("tab", { name: /第1層/u });
    await tab1.focus();
    await page.keyboard.press("ArrowRight");
    const tab2 = page.getByRole("tab", { name: /第2層/u });
    await expect(tab2).toHaveAttribute("aria-selected", "true");
    await expect(tab2).toBeFocused();

    await page.keyboard.press("End");
    const tab5 = page.getByRole("tab", { name: /第5層/u });
    await expect(tab5).toHaveAttribute("aria-selected", "true");
    await expect(tab5).toBeFocused();
  });

  test("shows static step diagram under prefers-reduced-motion and renders dark-mode print on white with black ink", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    // Verify dark-mode print resets card background to white and ink to black on Support screen
    await page.getByRole("button", { name: "支援先", exact: true }).click();
    await page.emulateMedia({ media: "print", colorScheme: "dark", reducedMotion: "reduce" });
    const printColors = await page.evaluate(() => {
      const card = document.querySelector(".care-card--emergency");
      const label = document.querySelector(".support-label");
      return {
        cardBg: card ? getComputedStyle(card).backgroundColor : "",
        labelColor: label ? getComputedStyle(label).color : "",
      };
    });
    expect(printColors.cardBg).toBe("rgb(255, 255, 255)");
    expect(printColors.labelColor).toBe("rgb(0, 0, 0)");

    // Switch back to screen + reducedMotion and verify static step diagram on C-01 lens 2
    await page.emulateMedia({ media: "screen", colorScheme: "dark", reducedMotion: "reduce" });
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();
    await page.getByRole("button", { name: /C-01/u }).click();
    await page.getByRole("button", { name: /スキップして見立てへ進む/u }).click();
    await page.getByRole("tab", { name: /第2層/u }).click();
    await page.getByRole("tabpanel").getByRole("button", { name: /模式図を開く/u }).click();

    await expect(page.getByRole("list", { name: "静止ステップ図" })).toBeVisible();
    await expect(page.getByRole("button", { name: /段階を再生/u })).toHaveCount(0);

    // Emulate print on the open diagram and confirm static step list remains visible
    await page.emulateMedia({ media: "print", colorScheme: "dark", reducedMotion: "reduce" });
    await expect(page.getByRole("list", { name: "静止ステップ図" })).toBeVisible();
  });
});
