// B-13: 支援先の「自分の連絡先」を、本番の作り（vite preview・Service Worker）と本物のブラウザで確かめる。
// 控える → 通信を完全に切って読み込み直す → 支援先から 1 回押すだけで電話できる（tel: リンク）。
// 119・110 の欄のすぐ下にあり、最初の画面に入る。印刷には名前と番号が載り、直す・消すのボタンは載らない。
// 医療者版から開いた支援先には出ない。
import { expect, test } from "@playwright/test";

test.describe("B-13 自分の連絡先: offline one-tap call, print, patient side only", () => {
  test("keeps a contact on this device and calls it in one tap after a full offline reload", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.waitForFunction(() => "serviceWorker" in navigator && navigator.serviceWorker.controller !== null, null, {
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "支援先", exact: true }).click();
    const mine = page.getByRole("region", { name: "自分の連絡先" });
    await mine.getByRole("button", { name: "連絡先を控える" }).click();
    await mine.getByLabel("だれ・どこ").fill("主治医（テストクリニック）");
    await mine.getByLabel("電話番号").fill("03-1234-5678");
    await mine.getByLabel(/メモ/u).fill("平日 9〜17 時");
    await mine.getByRole("button", { name: "控える", exact: true }).click();
    const name = "03-1234-5678 に電話する（主治医（テストクリニック））";
    await expect(mine.getByRole("link", { name })).toBeVisible();

    // 通信を完全に切り、Service Worker の控えから読み込み直す
    await context.setOffline(true);
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1, name: "支援先" })).toBeVisible();
    await expect(page.getByText(/オフラインで開いています/u)).toBeVisible();

    // 119・110 の欄のすぐ下にあり、スクロールせずに 1 回押すだけで電話できる
    const call = mine.getByRole("link", { name });
    await expect(call).toBeVisible();
    await expect(call).toHaveAttribute("href", "tel:0312345678");
    const emergencyBox = await page.getByRole("region", { name: "いますぐ危ないとき" }).boundingBox();
    const mineBox = await mine.boundingBox();
    const callBox = await call.boundingBox();
    expect(emergencyBox !== null && mineBox !== null && emergencyBox.y + emergencyBox.height <= mineBox.y).toBe(true);
    expect(callBox !== null && callBox.y + callBox.height <= 844).toBe(true);

    // 印刷：名前と番号は載り、直す・消すのボタンと入力欄は載らない。3 件に満たないぶんは、手で書き込める空欄を出す
    await page.emulateMedia({ media: "print" });
    await expect(mine.getByRole("heading", { level: 3, name: "主治医（テストクリニック）" })).toBeVisible();
    await expect(mine.getByText("03-1234-5678")).toBeVisible();
    await expect(mine.getByRole("button", { name: /控えを直す/u })).toBeHidden();
    await expect(mine.getByRole("button", { name: /控える/u })).toBeHidden();
    await expect(mine.getByText("この端末の中だけ", { exact: true })).toBeHidden();
    await expect(page.locator(".my-contacts__blanks li")).toHaveCount(2);
    await expect(page.locator(".my-contacts__blanks li").first()).toBeVisible();
    await page.emulateMedia({ media: "screen" });
    await expect(page.locator(".my-contacts__blanks li").first()).toBeHidden();

    // 医療者版から開いた支援先には、控えた連絡先を出さない
    await page.getByRole("button", { name: "医療者・支援者向け" }).click();
    await page.getByRole("button", { name: "支援先", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "支援先" })).toBeVisible();
    await expect(page.getByRole("region", { name: "自分の連絡先" })).toHaveCount(0);
    await expect(page.getByText("主治医（テストクリニック）")).toHaveCount(0);

    await context.setOffline(false);
  });
});
