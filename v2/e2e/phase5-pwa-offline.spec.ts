// Task 35 (Phase 5): Real-browser offline PWA E2E verification against production bundle (vite preview).
// Verifies Service Worker activation -> IndexedDB persistence -> context.setOffline(true) -> full reload offline ->
// calm offline banner, saved Pocket & PersonalResource, Support 119/110 single-line, Clinician C-06 offline, and 320px/200% overflow 0.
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

test.describe("Phase 5 E2E: PWA offline Service Worker reload across Pocket, Support 119/110, and Clinician", () => {
  test("installs precache SW, survives full reload while completely offline, and stays overflow-free at 320px/200%", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    // Wait for production Service Worker to install, activate, and claim this page
    await page.waitForFunction(() => "serviceWorker" in navigator && navigator.serviceWorker.controller !== null, null, {
      timeout: 15_000,
    });

    // Save starter If-Then and PersonalResource while online
    await page.getByRole("button", { name: /ポケットへ残す/u }).first().click();
    await page.getByLabel(/支えの名前/u).fill("オフラインでも開ける静かなメモ");
    await page.getByLabel(/いつ・どんなときに助かるか/u).fill("電波のない場所でも落ち着きたいとき");
    await page.getByRole("button", { name: /支えを追加する/u }).click();
    await expect(page.getByText("オフラインでも開ける静かなメモ")).toBeVisible();

    // Cut network completely and reload page from Service Worker cache
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });

    // Calm offline banner + saved local records are intact
    await expect(page.getByText(/オフラインで開いています/u)).toBeVisible();
    await expect(page.getByText("オフラインでも開ける静かなメモ")).toBeVisible();
    await assertNoHorizontalOverflow(page, "390px offline patient home");

    // Support screen 119/110 works 100% offline on 1 line
    await page.getByRole("button", { name: "支援先", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "支援先" })).toBeVisible();
    for (const number of ["119", "110"]) {
      const link = page.getByRole("link", { name: new RegExp(`^${number} `, "u") });
      await expect(link).toBeVisible();
      const rects = await link.evaluate((el) => el.getClientRects().length);
      expect(rects).toBe(1);
    }

    // Clinician V1 10-case catalog & C-06 work 100% offline with fixed debate
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();
    await page.getByRole("button", { name: /C-06/u }).click();
    await page.getByRole("button", { name: /4\. 多視点カンファレンス/u }).click();
    await expect(page.getByText("固定ディベート（医学レビュー未実施）").first()).toBeVisible();

    // 320px + 200% font size while offline
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await assertNoHorizontalOverflow(page, "320px 200% offline clinician + banner");

    await context.setOffline(false);
  });
});
