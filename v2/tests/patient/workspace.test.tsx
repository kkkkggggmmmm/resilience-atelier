// @vitest-environment jsdom
// Task 28 (TDD): PatientWorkspace full 3-space flow, IndexedDB persistence,
// Space 3 unbreakable shelf (no streak/ranking), opt-in notification default OFF,
// 2-step local clear, and zero-knowledge E2E encrypted sync UI (setup -> recovery key -> pull).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import { PATIENT_SCENARIOS } from "../../src/patient/patientData.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { pullAndDecryptSnapshot, setupEncryptedSync } from "../../src/patient/store/encryptedSync.ts";
import {
  createEmptyPatientState,
  readStoredPatientState,
  savePatientState,
  upsertPocketItem,
} from "../../src/patient/store/patientStore.ts";
import { NOT_SAVED_MESSAGES } from "../../src/patient/store/saveOutcome.ts";
import { WELCOME_BACK_THRESHOLD_MS } from "../../src/patient/studio/welcomeBack.ts";

afterEach(() => {
  cleanup();
});

describe("PatientWorkspace (3 spaces + local-first + E2E sync UI)", () => {
  it("opens in Space 1 (今すぐポケット) with zero login, switches across 3 spaces, supports 2-step delete, and keeps notification default OFF", async () => {
    const storage = createIndexedDbStorage({ namespace: "pat-ws-1", indexedDB: new IDBFactory() });
    const syncTransport = createMemorySyncTransport();

    render(
      <PatientWorkspace
        headingRef={{ current: null }}
        onOpenSupport={vi.fn()}
        storage={storage}
        syncTransport={syncTransport}
        now={() => 10_000}
      />,
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("当事者向け");
    // 開発の段階を示す札（V1 α）は当事者に見せない（B-1）
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("当事者向け");

    // Save a starter line in Space 1
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /ポケットへ残す/u }).length).toBeGreaterThan(0);
    });
    // 開いた直後の読み込み（端末の記録を読み、開いた時刻を書く）が終わってから押す。
    // 読み込みの前に押した操作は、読み込んだ記録で画面を入れ替えるため保存されない（そのことは画面で伝える）
    await waitFor(async () => {
      const loaded = await readStoredPatientState(storage, 10_000);
      expect(loaded.ok && loaded.value !== undefined).toBe(true);
    });
    const firstSave = screen.getAllByRole("button", { name: /ポケットへ残す/u })[0];
    if (firstSave !== undefined) {
      fireEvent.click(firstSave);
    }
    expect(await screen.findByText("ポケットへ残しました。")).toBeDefined();

    // Switch to Space 3 (アトリエの棚)
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const recordsSection = screen.getByRole("heading", { name: "これまでの記録" }).closest("section");
    if (recordsSection === null) {
      throw new Error("missing records section on the shelf");
    }
    // 保存の約束は事実の範囲で：「消えません」と言い切らず、ブラウザが消しうることと控えの取り方を書く（A-8）
    expect(recordsSection.textContent).not.toMatch(/消えません|消えずに/u);
    expect(within(recordsSection).getByText(/ブラウザが消すことがあります/u)).toBeDefined();

    // 棚の「消す」にも取り消しがある（消した 1 件だけを戻す・A-6）
    expect(within(recordsSection).getByText("手元に残した If-Then").nextSibling?.textContent).toBe("1 文");
    fireEvent.click(within(recordsSection).getByRole("button", { name: "消す" }));
    expect(within(recordsSection).getByText("手元に残した If-Then").nextSibling?.textContent).toBe("0 文");
    // 「消しました（元に戻す）」は、書き込みが終わってから出る
    fireEvent.click(await within(recordsSection).findByRole("button", { name: "元に戻す" }));
    expect(within(recordsSection).getByText("手元に残した If-Then").nextSibling?.textContent).toBe("1 文");
    // Must not show streak or ranking pressure
    expect(document.body.textContent).not.toContain("連続日数");
    expect(document.body.textContent).not.toContain("ランキング");

    // Notification is strictly OFF by default
    expect(screen.getByText(/いまのお知らせ：オフ（はじめはオフです）/u)).toBeDefined();

    // Local export shows JSON text
    fireEvent.click(screen.getByRole("button", { name: /端末の記録を書き出す/u }));
    expect(screen.getByLabelText(/書き出した記録（暗号化していない、そのまま読める形）/u)).toBeDefined();

    // 2-step delete clears stored items
    fireEvent.click(screen.getByRole("button", { name: /端末の記録をすべて消す/u }));
    fireEvent.click(screen.getByRole("button", { name: /本当に端末の記録をすべて消す/u }));
    await waitFor(() => {
      expect(screen.getByText("この端末の記録を消しました。")).toBeDefined();
    });

    storage.close();
  });

  it("deletes the on-device encrypted sync copy too and closes the sync key, so the same passphrase cannot bring the records back after a reload (A-3)", async () => {
    const idb = new IDBFactory();
    const storage = createIndexedDbStorage({ namespace: "pat-ws-wipe", indexedDB: idb });
    const syncTransport = createMemorySyncTransport();
    const first = render(
      <PatientWorkspace headingRef={{ current: null }} onOpenSupport={vi.fn()} storage={storage} syncTransport={syncTransport} />,
    );
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /ポケットへ残す/u }).length).toBeGreaterThan(0);
    });
    const firstSave = screen.getAllByRole("button", { name: /ポケットへ残す/u })[0];
    if (firstSave === undefined) {
      throw new Error("missing starter save button");
    }
    fireEvent.click(firstSave);

    // 同期を始める（この端末の中に暗号化コピーができる）
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const syncSection = screen.getByRole("region", { name: /暗号化した同期（試作）/u });
    fireEvent.change(within(syncSection).getByLabelText(/^ニックネーム（/u), { target: { value: "atelier-wipe" } });
    fireEvent.change(within(syncSection).getByLabelText(/合言葉（15 文字以上）/u), { target: { value: "quiet-forest-2026" } });
    fireEvent.click(within(syncSection).getByRole("button", { name: /暗号化して同期を始める/u }));
    await waitFor(
      () => {
        expect(within(syncSection).getByTestId("one-time-recovery-key")).toBeDefined();
      },
      { timeout: 15_000 },
    );

    // すべて消す：消すものを先に書き、消えたものだけを知らせる
    fireEvent.click(screen.getByRole("button", { name: /端末の記録をすべて消す/u }));
    expect(screen.getByText(/この端末の中にある同期用の暗号化コピー/u)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /本当に端末の記録をすべて消す/u }));
    await waitFor(() => {
      expect(screen.getByText(/同期用の暗号化コピー（1 件）も消し、同期の鍵を閉じました/u)).toBeDefined();
    });
    expect(syncSection.textContent).toContain("ロック中");
    expect(within(syncSection).queryByTestId("one-time-recovery-key")).toBeNull();
    first.unmount();

    // 読み込み直して、同じニックネームと合言葉で引き継ぎを試しても、記録は戻らない
    render(<PatientWorkspace headingRef={{ current: null }} onOpenSupport={vi.fn()} storage={storage} syncTransport={syncTransport} />);
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const syncAgain = screen.getByRole("region", { name: /暗号化した同期（試作）/u });
    fireEvent.change(within(syncAgain).getByLabelText("同期ニックネーム"), { target: { value: "atelier-wipe" } });
    fireEvent.change(within(syncAgain).getByLabelText("合言葉"), { target: { value: "quiet-forest-2026" } });
    fireEvent.click(within(syncAgain).getByRole("button", { name: /復号して引き継ぐ/u }));
    await waitFor(() => {
      expect(syncAgain.textContent).toContain("そのニックネームの暗号化データが見つかりませんでした");
    });
    expect(screen.getByText("手元に残した If-Then").nextSibling?.textContent).toBe("0 文");

    storage.close();
  }, 20_000);

  it("does not let a stale second tab overwrite what another tab saved; it reloads the latest and says so (A-6)", async () => {
    const idb = new IDBFactory();
    const storageA = createIndexedDbStorage({ namespace: "pat-ws-tabs", indexedDB: idb });
    const storageB = createIndexedDbStorage({ namespace: "pat-ws-tabs", indexedDB: idb });
    const [starterB, starterA] = PATIENT_SCENARIOS.starterPocketLines;
    if (starterA === undefined || starterB === undefined) {
      throw new Error("need two starter lines");
    }
    const storedState = async () => {
      const res = await readStoredPatientState(storageA);
      if (!res.ok) {
        throw new Error("could not read storage");
      }
      return res.value;
    };

    // タブ A を開いて読み込みを待つ
    const tabA = render(
      <PatientWorkspace headingRef={{ current: null }} onOpenSupport={vi.fn()} storage={storageA} syncTransport={createMemorySyncTransport()} now={() => 20_000} />,
    );
    await waitFor(async () => {
      expect((await storedState())?.lastVisitAt).toBe(20_000);
    });

    // タブ B を開き、1 文を残す
    const tabB = render(
      <PatientWorkspace headingRef={{ current: null }} onOpenSupport={vi.fn()} storage={storageB} syncTransport={createMemorySyncTransport()} now={() => 30_000} />,
    );
    await waitFor(async () => {
      expect((await storedState())?.lastVisitAt).toBe(30_000);
    });
    const saveButtonsB = within(tabB.container).getAllByRole("button", { name: /ポケットへ残す/u });
    const saveB = saveButtonsB[0];
    if (saveB === undefined) {
      throw new Error("missing starter save button in tab B");
    }
    fireEvent.click(saveB);
    await waitFor(async () => {
      expect((await storedState())?.pocketItems.map((item) => item.thenAction)).toEqual([starterB.thenAction]);
    });

    // 古いままのタブ A で別の 1 文を残しても、タブ B の 1 文を上書きしない
    const saveA = within(tabA.container).getAllByRole("button", { name: /ポケットへ残す/u })[1];
    if (saveA === undefined) {
      throw new Error("missing starter save button in tab A");
    }
    fireEvent.click(saveA);
    await waitFor(() => {
      expect(within(tabA.container).getByText(/上書きせずに、最新の記録を読み込みました/u)).toBeDefined();
    });
    expect((await storedState())?.pocketItems.map((item) => item.thenAction)).toEqual([starterB.thenAction]);
    // タブ A の画面も、端末の最新（タブ B の 1 文）に入れ替わっている
    expect(tabA.container.textContent).toContain(starterB.thenAction);
    // いまの操作は保存していないことを、押した場所の近く（ポケットの知らせ）で伝える。上の知らせは、なぜ（別のタブ）だけを言い、同じことを重ねない
    expect(within(tabA.container).getByText(NOT_SAVED_MESSAGES.reloaded)).toBeDefined();
    expect(within(tabA.container).queryByText(/いまの操作は保存していないので/u)).toBeNull();

    // 入れ替わったあとのタブ A の操作は、ふつうに保存される
    fireEvent.click(within(tabA.container).getByRole("button", { name: /3\. アトリエの棚/u }));
    fireEvent.click(within(tabA.container).getByRole("button", { name: "棚へしまう" }));
    await waitFor(async () => {
      expect((await storedState())?.pocketItems.map((item) => item.pinnedInPocket)).toEqual([false]);
    });
    await waitFor(() => {
      expect(within(tabA.container).queryByText(/上書きせずに/u)).toBeNull();
    });

    // タブ B に戻ってきたら、端末の最新を読み直して、そう知らせる
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => {
      expect(within(tabB.container).getByText("別のタブ（または別のウィンドウ）で更新された記録を読み込みました。")).toBeDefined();
    });
    fireEvent.click(within(tabB.container).getByRole("button", { name: /3\. アトリエの棚/u }));
    expect(within(tabB.container).getByRole("button", { name: "ポケットへ戻す" })).toBeDefined();

    storageA.close();
    storageB.close();
  });

  it("asks with counts before a backup restore replaces the records, and keeps them when cancelled (A-6)", async () => {
    const storage = createIndexedDbStorage({ namespace: "pat-ws-restore", indexedDB: new IDBFactory() });
    let seeded = upsertPocketItem(createEmptyPatientState(50_000), { origin: "own", ifCondition: "条件一", thenAction: "一手一", pinnedInPocket: true }, 50_001);
    seeded = upsertPocketItem(seeded, { origin: "own", ifCondition: "条件二", thenAction: "一手二", pinnedInPocket: true }, 50_002);
    await savePatientState(storage, seeded);
    render(
      <PatientWorkspace headingRef={{ current: null }} onOpenSupport={vi.fn()} storage={storage} syncTransport={createMemorySyncTransport()} now={() => 50_100} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const ifThenCount = () => screen.getByText("手元に残した If-Then").nextSibling?.textContent;
    await waitFor(() => {
      expect(ifThenCount()).toBe("2 文");
    });

    // 2 文の暗号化バックアップを作る
    const privacy = screen.getByRole("region", { name: /この端末の記録（書き出す・暗号化して控える・すべて消す）/u });
    fireEvent.change(within(privacy).getByLabelText(/バックアップ用の合言葉/u), { target: { value: "calm-morning-walk-2026" } });
    fireEvent.click(within(privacy).getByRole("button", { name: /暗号化バックアップを作成する/u }));
    const bundleArea = await within(privacy).findByLabelText<HTMLTextAreaElement>(/暗号化バックアップのデータ$/u, undefined, { timeout: 15_000 });
    const bundleJson = bundleArea.value;

    // バックアップのあとで 1 文を消す（いまの記録は 1 文）
    fireEvent.click(screen.getAllByRole("button", { name: "消す" })[0] as HTMLElement);
    expect(ifThenCount()).toBe("1 文");

    // 読み込むと、置き換える前に数を見せて確かめる。「やめる」なら、いまの記録はそのまま
    const restoreWith = async () => {
      fireEvent.change(within(privacy).getByLabelText(/暗号化バックアップのデータを貼り付け/u), { target: { value: bundleJson } });
      fireEvent.change(within(privacy).getByLabelText("合言葉"), { target: { value: "calm-morning-walk-2026" } });
      fireEvent.click(within(privacy).getByRole("button", { name: /端末内で復号して復元する/u }));
      return within(privacy).findByRole("group", { name: "いまの記録を、暗号化バックアップの記録に置き換えますか" }, { timeout: 15_000 });
    };
    const firstAsk = await restoreWith();
    expect(firstAsk.textContent).toContain("いまこの端末にある記録（置き換えると消えます）If-Then 1 文");
    expect(firstAsk.textContent).toContain("読み込む記録If-Then 2 文");
    expect(document.activeElement).toBe(firstAsk);
    fireEvent.click(within(firstAsk).getByRole("button", { name: "やめる（いまの記録を残す）" }));
    expect(privacy.textContent).toContain("読み込みをやめました。いまの記録はそのままです。");
    expect(ifThenCount()).toBe("1 文");

    // 「置き換える」を押したときだけ置き換える
    const secondAsk = await restoreWith();
    fireEvent.click(within(secondAsk).getByRole("button", { name: "置き換える" }));
    expect(ifThenCount()).toBe("2 文");
    // 「置き換えました」は、書き込みが終わってから出る
    await waitFor(() => {
      expect(privacy.textContent).toContain("暗号化バックアップを端末内で復号し、記録を置き換えました。");
    });
    storage.close();
  }, 30_000);

  it("asks before the sync panel overwrites a used nickname, replaces the records, or rebuilds with a new key (A-6)", async () => {
    const storage = createIndexedDbStorage({ namespace: "pat-ws-sync-guard", indexedDB: new IDBFactory() });
    const transport = createMemorySyncTransport();
    // この端末には 1 文、同期データには 2 文
    await savePatientState(
      storage,
      upsertPocketItem(createEmptyPatientState(40_000), { origin: "own", ifCondition: "夕方に疲れたら", thenAction: "湯を沸かす", pinnedInPocket: true }, 40_001),
    );
    let remote = upsertPocketItem(createEmptyPatientState(39_000), { origin: "own", ifCondition: "条件R1", thenAction: "一手R1", pinnedInPocket: true }, 39_001);
    remote = upsertPocketItem(remote, { origin: "own", ifCondition: "条件R2", thenAction: "一手R2", pinnedInPocket: true }, 39_002);
    const seeded = await setupEncryptedSync({ nickname: "atelier-keep", passphrase: "first-quiet-pass-01", snapshot: remote, transport, nowMs: 39_010 });
    expect(seeded.ok).toBe(true);

    render(<PatientWorkspace headingRef={{ current: null }} onOpenSupport={vi.fn()} storage={storage} syncTransport={transport} now={() => 40_100} />);
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const ifThenCount = () => screen.getByText("手元に残した If-Then").nextSibling?.textContent;
    await waitFor(() => {
      expect(ifThenCount()).toBe("1 文");
    });
    const sync = screen.getByRole("region", { name: /暗号化した同期（試作）/u });

    // 1) 使われているニックネームで始めても、黙って上書きしない
    fireEvent.change(within(sync).getByLabelText(/^ニックネーム（/u), { target: { value: "atelier-keep" } });
    fireEvent.change(within(sync).getByLabelText(/合言葉（15 文字以上）/u), { target: { value: "second-quiet-pass-02" } });
    fireEvent.click(within(sync).getByRole("button", { name: /暗号化して同期を始める/u }));
    const overwriteAsk = await within(sync).findByRole("group", { name: "「atelier-keep」の同期データが、この端末の中にすでにあります" }, { timeout: 15_000 });
    expect(within(sync).queryByTestId("one-time-recovery-key")).toBeNull();
    fireEvent.click(within(overwriteAsk).getByRole("button", { name: "やめる" }));
    expect(sync.textContent).toContain("始めるのをやめました。前の同期データはそのままです。");
    const stillOld = await pullAndDecryptSnapshot({ nickname: "atelier-keep", secret: { kind: "passphrase", passphrase: "first-quiet-pass-01" }, transport });
    expect(stillOld.ok).toBe(true);

    // 2) 引き継ぎは、数を見せて確かめる。「やめる」なら記録もそのまま、同期の鍵も開かない
    const pullWith = async () => {
      fireEvent.change(within(sync).getByLabelText("同期ニックネーム"), { target: { value: "atelier-keep" } });
      fireEvent.change(within(sync).getByLabelText("合言葉"), { target: { value: "first-quiet-pass-01" } });
      fireEvent.click(within(sync).getByRole("button", { name: /復号して引き継ぐ/u }));
      return within(sync).findByRole("group", { name: "いまの記録を、「atelier-keep」の同期データの記録に置き換えますか" }, { timeout: 15_000 });
    };
    const pullAsk = await pullWith();
    expect(pullAsk.textContent).toContain("いまこの端末にある記録（置き換えると消えます）If-Then 1 文");
    expect(pullAsk.textContent).toContain("読み込む記録If-Then 2 文");
    fireEvent.click(within(pullAsk).getByRole("button", { name: "やめる（いまの記録を残す）" }));
    expect(sync.textContent).toContain("引き継ぎをやめました。いまの記録はそのままです（同期の鍵も開いていません）。");
    expect(sync.textContent).toContain("ロック中");
    expect(ifThenCount()).toBe("1 文");
    const pullAgain = await pullWith();
    fireEvent.click(within(pullAgain).getByRole("button", { name: "置き換える" }));
    expect(ifThenCount()).toBe("2 文");
    expect(sync.textContent).toContain("開いています（atelier-keep・この起動中のみ）");

    // 3) 鍵紛失時の作り直し：合言葉が空なら押せない。押せても、ニックネームを入れるまで消さない
    const resetButton = within(sync).getByRole<HTMLButtonElement>("button", { name: /鍵紛失時：同期データを破棄して手元から作り直す/u });
    fireEvent.change(within(sync).getByLabelText("同期ニックネーム"), { target: { value: "atelier-keep" } });
    fireEvent.change(within(sync).getByLabelText("合言葉"), { target: { value: "" } });
    expect(resetButton.disabled).toBe(true);
    expect(sync.textContent).toContain("ニックネームと「新しい合言葉」");
    fireEvent.change(within(sync).getByLabelText("合言葉"), { target: { value: "third-quiet-pass-03" } });
    expect(resetButton.disabled).toBe(false);
    fireEvent.click(resetButton);
    const rebuildAsk = within(sync).getByRole("group", { name: "「atelier-keep」の同期データを破棄して、作り直しますか" });
    const rebuildButton = within(rebuildAsk).getByRole<HTMLButtonElement>("button", { name: "破棄して作り直す" });
    expect(rebuildButton.disabled).toBe(true);
    const typed = within(rebuildAsk).getByLabelText(/確かめのため、ニックネーム「atelier-keep」/u);
    fireEvent.change(typed, { target: { value: "atelier-kee" } });
    expect(rebuildButton.disabled).toBe(true);
    fireEvent.change(typed, { target: { value: "atelier-keep" } });
    expect(rebuildButton.disabled).toBe(false);
    fireEvent.click(rebuildButton);
    await waitFor(
      () => {
        expect(sync.textContent).toContain("古い同期データを破棄し、この端末の記録から新しい鍵で作り直しました。");
      },
      { timeout: 15_000 },
    );
    const oldPass = await pullAndDecryptSnapshot({ nickname: "atelier-keep", secret: { kind: "passphrase", passphrase: "first-quiet-pass-01" }, transport });
    expect(oldPass.ok ? "ok" : oldPass.error).toBe("wrong_secret");
    const newPass = await pullAndDecryptSnapshot({ nickname: "atelier-keep", secret: { kind: "passphrase", passphrase: "third-quiet-pass-03" }, transport });
    expect(newPass.ok ? newPass.value.snapshot.pocketItems.length : -1).toBe(2);
    storage.close();
  }, 60_000);

  it("shows Welcome-Back 3-choice banner when returning after 7+ days and completes E2E encrypted sync setup with one-time recovery key", async () => {
    const storage = createIndexedDbStorage({ namespace: "pat-ws-2", indexedDB: new IDBFactory() });
    const syncTransport = createMemorySyncTransport();
    const initial = { ...createEmptyPatientState(1_000), lastVisitAt: 1_000 };
    await savePatientState(storage, initial);

    render(
      <PatientWorkspace
        headingRef={{ current: null }}
        onOpenSupport={vi.fn()}
        storage={storage}
        syncTransport={syncTransport}
        now={() => 1_000 + WELCOME_BACK_THRESHOLD_MS + 10_000}
      />,
    );

    // Welcome-back banner appears automatically
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /おかえりなさい/u })).toBeDefined();
    });
    fireEvent.click(screen.getByRole("button", { name: /今日は休む/u }));
    expect(screen.getByRole("region", { name: /リカバリーギア/u })).toBeDefined();

    // Open Space 3 -> E2E Encrypted Sync setup
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const syncSection = screen.getByRole("region", { name: /暗号化した同期（試作）/u });
    fireEvent.change(within(syncSection).getByLabelText(/^ニックネーム（/u), { target: { value: "atelier-demo" } });
    fireEvent.change(within(syncSection).getByLabelText(/合言葉（15 文字以上）/u), { target: { value: "quiet-forest-2026" } });
    fireEvent.click(within(syncSection).getByRole("button", { name: /暗号化して同期を始める/u }));

    await waitFor(
      () => {
        expect(within(syncSection).getByTestId("one-time-recovery-key").textContent).toMatch(/^[0-9A-Z]{5}(?:-[0-9A-Z]{5}){7}$/u);
      },
      { timeout: 15_000 },
    );
    const issuedKey = within(syncSection).getByTestId("one-time-recovery-key").textContent;

    // コピーできない環境では「コピー済み」と出さず、書き写すよう案内する（B-9）
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const refusedWrite = vi.fn(() => Promise.reject(new Error("NotAllowedError")));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: refusedWrite } });
    try {
      fireEvent.click(within(syncSection).getByRole("button", { name: /リカバリキーをコピー/u }));
      await waitFor(() => {
        expect(within(syncSection).getByRole("alert").textContent).toContain("コピーできませんでした");
      });
      expect(refusedWrite).toHaveBeenCalledTimes(1);
      expect(within(syncSection).queryByText("コピー済み")).toBeNull();

      // 控える前に別の空間へ移って戻っても、キーと開いた同期は残る（この起動中のメモリだけ・保存はしない）
      fireEvent.click(screen.getByRole("button", { name: /1\. 今すぐポケット/u }));
      expect(screen.queryByTestId("one-time-recovery-key")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
      const syncAgain = screen.getByRole("region", { name: /暗号化した同期（試作）/u });
      expect(within(syncAgain).getByTestId("one-time-recovery-key").textContent).toBe(issuedKey);
      expect(syncAgain.textContent).toContain("開いています（atelier-demo・この起動中のみ）");

      // 写せたときだけ「コピー済み」
      const acceptedWrite = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: acceptedWrite } });
      fireEvent.click(within(syncAgain).getByRole("button", { name: /リカバリキーをコピー/u }));
      await waitFor(() => {
        expect(within(syncAgain).getByRole("button", { name: /コピー済み/u })).toBeDefined();
      });
      expect(acceptedWrite).toHaveBeenCalledWith(issuedKey);

      // 本人が「控えた」と押したら閉じる
      fireEvent.click(within(syncAgain).getByRole("button", { name: /控えたので表示を閉じる/u }));
      expect(within(syncAgain).queryByTestId("one-time-recovery-key")).toBeNull();
    } finally {
      if (clipboardDescriptor === undefined) {
        Reflect.deleteProperty(navigator, "clipboard");
      } else {
        Object.defineProperty(navigator, "clipboard", clipboardDescriptor);
      }
    }

    storage.close();
  }, 20_000);
});
