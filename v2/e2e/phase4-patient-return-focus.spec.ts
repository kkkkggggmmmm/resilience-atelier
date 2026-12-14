// 段 2・B-5／B-6／B-7 の実ブラウザ確認。
// - B-5：全画面（「大きく読む」「診察で見せる」）で Tab を 10 回押しても外へ出ない。中から 1 手で支援先へ。閉じたら開いたボタンへ戻る。
// - B-6：背の低い画面（高さ 568px）で下まで読んでも、右下の「支援先」から 1 手で支援先へ。高い画面では右下には出さない。
// - B-7：支援先から戻ると、同じ教材・書きかけの文字・読んでいた位置へ戻る。
import { expect, test, type Page } from "@playwright/test";

async function focusIsInsideDialog(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const dialog = document.querySelector('[role="dialog"]');
    return dialog !== null && dialog.contains(document.activeElement);
  });
}

async function pressTabTenTimesInside(page: Page): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press(i % 3 === 2 ? "Shift+Tab" : "Tab");
    expect(await focusIsInsideDialog(page), `Tab ${String(i + 1)} 回目`).toBe(true);
  }
}

test.describe("Stage 2 B-5/B-6/B-7: full-screen focus, 支援先 on short screens, and coming back to the same place", () => {
  test("keeps Tab inside the read-large view, offers 支援先 inside, and returns focus to 大きく読む", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#pocket");
    await page.getByRole("list", { name: "見本（そのまま使えます）" }).getByRole("button", { name: "ポケットへ残す" }).first().click();
    const readLarge = page.getByRole("button", { name: "大きく読む" });
    await readLarge.click();
    const dialog = page.getByRole("dialog", { name: "手元の一文（拡大表示）" });
    await expect(dialog).toBeVisible();
    await pressTabTenTimesInside(page);
    await expect(dialog.getByRole("button", { name: "支援先" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(readLarge).toBeFocused();
  });

  test("keeps Tab inside the clinic view and returns focus to the show button", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#pocket");
    await page.getByLabel(/診察で見せる一文/u).fill("薬の眠気がつらく、相談したいです。");
    await page.getByRole("button", { name: /この一文を控える/u }).click();
    const showButton = page.getByRole("button", { name: /診察で大きく見せる/u });
    await showButton.click();
    const dialog = page.getByRole("dialog", { name: /診察で見せる一行（表示中）/u });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "見せ終わる" })).toBeFocused();
    await pressTabTenTimesInside(page);
    await expect(dialog.getByRole("button", { name: "支援先" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(showButton).toBeFocused();
  });

  test("shows a corner 支援先 on a short screen once the header has scrolled away, and comes back to the same place", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 568 });
    await page.goto("/#studio/mod-pause-reply");
    const corner = page.locator(".support-button--floating");
    await expect(corner).toHaveCount(0);
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await expect(corner).toBeVisible();
    const box = await corner.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(568);
    const scrolledTo = await page.evaluate(() => Math.round(window.scrollY));

    await corner.click();
    await expect(page.getByRole("heading", { level: 1, name: "支援先" })).toBeVisible();
    await expect(corner).toHaveCount(0);
    await page.getByRole("button", { name: "もとの画面へ戻る" }).click();
    await expect(page).toHaveURL(/#studio\/mod-pause-reply$/u);
    await expect(page.getByRole("heading", { level: 2, name: "返事は、確かめてからでいい" })).toBeVisible();
    const backAt = await page.evaluate(() => Math.round(window.scrollY));
    expect(Math.abs(backAt - scrolledTo)).toBeLessThanOrEqual(2);
  });

  test("never shows the corner button on a tall screen, where the header stays on top", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#studio/mod-pause-reply");
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.waitForTimeout(200);
    await expect(page.locator(".support-button--floating")).toHaveCount(0);
    await expect(page.locator(".app-header .support-button")).toBeInViewport();
  });

  test("keeps the half-written line, the module and the reading position after 支援先 → もとの画面へ戻る", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#studio/mod-pause-reply");
    await page.locator("summary", { hasText: "自分の言い方に整える（試作）" }).click();
    await page.getByLabel(/言い換えたい一文/u).fill("書きかけの一文");
    await page.evaluate(() => {
      window.scrollTo(0, 600);
    });
    const before = await page.evaluate(() => Math.round(window.scrollY));
    const headerSupport = page.locator(".app-header .support-button");
    await headerSupport.click();
    await expect(page.getByRole("heading", { level: 1, name: "支援先" })).toBeVisible();
    await page.getByRole("button", { name: "もとの画面へ戻る" }).click();

    await expect(page).toHaveURL(/#studio\/mod-pause-reply$/u);
    await expect(page.getByLabel(/言い換えたい一文/u)).toHaveValue("書きかけの一文");
    const after = await page.evaluate(() => Math.round(window.scrollY));
    expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
    await expect(headerSupport).toBeFocused();
  });
});
