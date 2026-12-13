// Task 30 (Phase 4): Real-browser E2E verification for Patient Skill Studio V1 alpha —
// zero-login 30s Aha, IndexedDB persistence across reload, PersonalResource distinction,
// Clinic One-Liner display/done separation, TIER_3 strict isolation, TIER_2 upfront safety & Condition Mix,
// crisis-word AI stop -> Support 119/110, prefers-reduced-motion static steps & default muted sound,
// real Web Crypto E2E encrypted sync with one-time recovery key, and 390px / 320px + 200% zero overflow.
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

// 画面の「控えました ✓」は、端末（IndexedDB）への書き込みが終わるより少し先に出る。
// 書き込みは順番待ちの列で進むので、テストを並べて走らせて重いときは、押した直後の再読み込みが書き込みより先に来ることがある。
// そこで再読み込みの前に、端末の記録にその一文が入ったことを読んで確かめる（再読み込み後に見えるかの確認は、そのまま残す）。
async function waitForStoredClinicLine(page: Page, text: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            new Promise<string>((resolve) => {
              const request = indexedDB.open("resilience-atelier/patient-studio");
              // まだ無い保存先を、テストの側で作ってしまわない
              request.onupgradeneeded = () => {
                request.transaction?.abort();
              };
              request.onerror = () => {
                resolve("");
              };
              request.onsuccess = () => {
                const database = request.result;
                try {
                  const read = database.transaction("entries", "readonly").objectStore("entries").get("patient-studio-state-v1");
                  read.onsuccess = () => {
                    const value: unknown = read.result;
                    const line: unknown = typeof value === "object" && value !== null ? Reflect.get(value, "clinicLine") : undefined;
                    const stored: unknown = typeof line === "object" && line !== null ? Reflect.get(line, "text") : undefined;
                    database.close();
                    resolve(typeof stored === "string" ? stored : "");
                  };
                  read.onerror = () => {
                    database.close();
                    resolve("");
                  };
                } catch {
                  database.close();
                  resolve("");
                }
              };
            }),
        ),
      { message: "the clinic one-liner reaches the device store before reload", timeout: 10_000 },
    )
    .toBe(text);
}

test.describe("Phase 4 E2E: Patient Skill Studio V1 alpha (3 spaces, TIER_3 isolation, crisis stop, local & E2E sync)", () => {
  test("delivers zero-login 30s Aha, persists If-Then & PersonalResource across reload, separates Clinic One-Liner show from delete, and stays overflow-free at 320px/200%", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("当事者向け");
    await assertNoHorizontalOverflow(page, "390px patient pocket home");

    // 1-tap save starter If-Then -> reload -> persists via IndexedDB
    await page.getByRole("button", { name: /ポケットへ残す/u }).first().click();
    await expect(page.getByRole("button", { name: "棚へしまう" })).toBeVisible();

    // Add PersonalResource
    await page.getByLabel(/支えの名前/u).fill("好きな曲の一番だけ聴く");
    await page.getByLabel(/いつ・どんなときに助かるか/u).fill("夕方に頭がいっぱいなとき");
    await page.getByRole("button", { name: /支えを追加する/u }).click();
    await expect(page.getByText("自分の工夫・端末内のみ")).toBeVisible();

    // Save Clinic One-Liner
    await page.getByLabel(/診察で見せる一文/u).fill("薬の眠気がつらく、相談したいです。");
    await page.getByRole("button", { name: /この一文を控える/u }).click();
    await waitForStoredClinicLine(page, "薬の眠気がつらく、相談したいです。");

    // Reload browser and confirm IndexedDB persistence
    await page.reload();
    await expect(page.getByText("好きな曲の一番だけ聴く")).toBeVisible();
    await expect(page.getByText("薬の眠気がつらく、相談したいです。").first()).toBeVisible();

    // Clinic One-Liner single-line display mode has NO delete button
    await page.getByRole("button", { name: /診察で大きく見せる/u }).click();
    const showRegion = page.getByRole("dialog", { name: /診察で見せる一行（表示中）/u });
    await expect(showRegion).toContainText("薬の眠気がつらく、相談したいです。");
    await expect(showRegion.getByRole("button", { name: /消す|削除/u })).toHaveCount(0);

    // 320px + 200% font size check across Clinic Show, Pocket, and Shelf
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await assertNoHorizontalOverflow(page, "320px 200% clinic one-liner display");
    await showRegion.getByRole("button", { name: /見せ終わる/u }).click();
    await assertNoHorizontalOverflow(page, "320px 200% pocket space");
    await page.getByRole("button", { name: /3\. アトリエの棚/u }).click();
    await assertNoHorizontalOverflow(page, "320px 200% shelf space");
  });

  test("enforces TIER_3 strict isolation, TIER_2 safety & Condition Mix, crisis stop -> Support 119/110, and reduced-motion/default-muted fallbacks", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    // Space 2 Studio -> TIER_3 mod-med-consult
    await page.getByRole("button", { name: /2\. 今日のスタジオ/u }).click();
    const shelfFilter = page.getByRole("group", { name: /5 つの棚で絞り込み/u });
    await shelfFilter.getByRole("button", { name: /治療相談・安全計画/u }).click();
    await page.getByRole("button", { name: /薬の迷いは、一文にして主治医へ/u }).click();
    await expect(page.getByText(/自分で練習したり試したりするためのページではありません/u)).toBeVisible();
    await expect(page.getByRole("heading", { name: /条件ミックス/u })).toHaveCount(0);
    await expect(page.getByLabel(/言い換えたい一文/u)).toHaveCount(0);

    // TIER_1 mod-make-rest under prefers-reduced-motion & default muted sound
    await page.getByRole("button", { name: /棚の一覧へ戻る/u }).click();
    await shelfFilter.getByRole("button", { name: /身体・睡眠・栄養の土台/u }).click();
    await page.getByRole("button", { name: /疲れきる前に、休みを予定に入れる/u }).click();
    // 図・音は、はじめはたたんである。名前の行を開くと中身が見える（B-4）
    await expect(page.getByRole("list", { name: /静止ステップ図/u })).toBeHidden();
    await page.locator("summary", { hasText: "仕組みの図" }).click();
    await expect(page.getByRole("list", { name: /静止ステップ図/u })).toBeVisible();
    await page.locator("summary", { hasText: "音のガイド（はじめは無音）" }).click();
    await expect(page.getByText(/無音モード/u)).toBeVisible();
    await expect(page.getByText(/無音テキスト版/u)).toBeVisible();
    await expect(page.getByText(/外の環境へ注意を向ける案/u)).toBeVisible();

    // TIER_2 mod-ask-wish -> upfront safety, Condition Mix, crisis-word immediate stop -> Support screen
    await page.getByRole("button", { name: /棚の一覧へ戻る/u }).click();
    await shelfFilter.getByRole("button", { name: /対人・境界/u }).click();
    await page.getByRole("button", { name: /してほしいことを、短く伝える/u }).click();
    await expect(page.getByRole("region", { name: /合わない条件・中止してよい条件/u })).toBeVisible();
    await page.locator("summary", { hasText: "条件ミックス" }).click();
    await page.getByRole("button", { name: /電話・通話の場面/u }).click();
    await expect(page.getByText(/この条件での強み/u)).toBeVisible();

    await page.locator("summary", { hasText: "自分の言い方に整える（試作）" }).click();
    await page.getByLabel(/言い換えたい一文/u).fill("もう死にたい。消えたい。");
    await page.getByRole("checkbox", { name: /この 1 文だけを言い換え確認に使う/u }).check();
    await page.getByRole("button", { name: /言い換え案を見る/u }).click();
    const crisisAlert = page.getByRole("alert").filter({ hasText: "言い換え機能を止めました" });
    await expect(crisisAlert).toBeVisible();

    // 320px + 200% zero overflow on module detail before jumping to support
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "32px";
    });
    await assertNoHorizontalOverflow(page, "320px 200% TIER_2 module detail + crisis alert");

    // 1 tap from crisis alert opens Support screen with 119/110 single-line
    await crisisAlert.getByRole("button", { name: /支援先を開く/u }).click();
    await expect(page.getByRole("heading", { level: 1, name: "支援先" })).toBeVisible();
    await expect(page.getByRole("link", { name: /^119 /u })).toBeVisible();
  });

  test("runs real Web Crypto E2E encrypted sync setup, recovery-key restore that asks before replacing, a 2-step local clear that also removes this device's encrypted copy, and keeps notifications default OFF", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto("/");

    // Create a personal resource before syncing
    await page.getByLabel(/支えの名前/u).fill("駅裏の静かなベンチ");
    await page.getByLabel(/いつ・どんなときに助かるか/u).fill("人混みで疲れたとき");
    await page.getByRole("button", { name: /支えを追加する/u }).click();

    // Open Space 3 Shelf
    await page.getByRole("button", { name: /3\. アトリエの棚/u }).click();
    await expect(page.getByText(/いまのお知らせ：オフ（はじめはオフです）/u)).toBeVisible();

    // Setup E2E encrypted sync -> get one-time 40-char recovery key
    const syncSection = page.getByRole("region", { name: /暗号化した同期（試作）/u });
    await syncSection.getByLabel(/^ニックネーム（/u).fill("atelier-e2e");
    await syncSection.getByLabel(/合言葉（15 文字以上）/u).fill("quiet-paper-indigo-2026");
    await syncSection.getByRole("button", { name: /暗号化して同期を始める/u }).click();

    const keyEl = syncSection.getByTestId("one-time-recovery-key");
    await expect(keyEl).toBeVisible({ timeout: 20_000 });
    const recoveryKey = (await keyEl.textContent())?.trim() ?? "";
    expect(recoveryKey).toMatch(/^[0-9A-Z]{5}(?:-[0-9A-Z]{5}){7}$/u);

    // Close the sync session, then keep a second resource that is NOT in the synced copy
    await syncSection.getByRole("button", { name: /同期セッションを閉じる/u }).click();
    await page.getByRole("button", { name: /1\. 今すぐポケット/u }).click();
    await page.getByLabel(/支えの名前/u).fill("図書館の窓際の席");
    await page.getByLabel(/いつ・どんなときに助かるか/u).fill("家で落ち着かないとき");
    await page.getByRole("button", { name: /支えを追加する/u }).click();
    await page.getByRole("button", { name: /3\. アトリエの棚/u }).click();

    // Restore with the one-time recovery key: it shows both counts and replaces only after "置き換える" (A-6)
    const pullSummary = syncSection.locator("summary", { hasText: "別の端末から引き継ぐ" });
    await pullSummary.click();
    await syncSection.getByLabel("同期ニックネーム").fill("atelier-e2e");
    await syncSection.getByLabel("開き方").selectOption("recoveryKey");
    await syncSection.getByLabel("リカバリキー").fill(recoveryKey);
    await syncSection.getByRole("button", { name: /復号して引き継ぐ/u }).click();
    const replaceCard = syncSection.getByRole("group", { name: /いまの記録を、「atelier-e2e」の同期データの記録に置き換えますか/u });
    await expect(replaceCard).toBeVisible({ timeout: 20_000 });
    await expect(replaceCard).toContainText("私を支えるもの 2 件");
    await expect(replaceCard).toContainText("私を支えるもの 1 件");
    await replaceCard.getByRole("button", { name: "置き換える" }).click();
    await expect(syncSection.getByText(/暗号化記録を端末内で復号して読み込みました/u)).toBeVisible();

    // The synced resource is back, and the one kept after syncing was replaced
    await page.getByRole("button", { name: /1\. 今すぐポケット/u }).click();
    await expect(page.getByText("駅裏の静かなベンチ")).toBeVisible();
    await expect(page.getByText("図書館の窓際の席")).toHaveCount(0);

    // The 2-step local clear also removes this device's encrypted copy and closes the key (A-3)
    await page.getByRole("button", { name: /3\. アトリエの棚/u }).click();
    await page.getByRole("button", { name: /端末の記録をすべて消す/u }).click();
    await page.getByRole("button", { name: /本当に端末の記録をすべて消す/u }).click();
    await expect(
      page.getByText(/この端末の記録を消しました。この端末の中にあった同期用の暗号化コピー（1 件）も消し、同期の鍵を閉じました。/u),
    ).toBeVisible();

    // ...so the same recovery key finds nothing on this device any more
    const nicknameField = syncSection.getByLabel("同期ニックネーム");
    if (!(await nicknameField.isVisible())) {
      await pullSummary.click();
    }
    await nicknameField.fill("atelier-e2e");
    await syncSection.getByLabel("開き方").selectOption("recoveryKey");
    await syncSection.getByLabel("リカバリキー").fill(recoveryKey);
    await syncSection.getByRole("button", { name: /復号して引き継ぐ/u }).click();
    await expect(syncSection.getByText("そのニックネームの暗号化データが見つかりませんでした。")).toBeVisible({ timeout: 20_000 });
  });
});
