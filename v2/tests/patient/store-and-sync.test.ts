// Task 25 (TDD): Local-first IndexedDB patient store (with failure transparency, export, clear)
// and zero-knowledge E2E encrypted sync (real Web Crypto PBKDF2-SHA256 + AES-GCM-256, recovery key,
// tamper detection, cloud wipe + local reinit).
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport, createUnconfiguredSyncTransport } from "../../src/adapters/syncAdapter.ts";
import {
  pullAndDecryptSnapshot,
  pushEncryptedSnapshot,
  resetCloudVaultAndReinit,
  setupEncryptedSync,
} from "../../src/patient/store/encryptedSync.ts";
import {
  addPersonalResource,
  clearPatientState,
  createEmptyPatientState,
  exportPatientStateJson,
  fingerprintPatientState,
  loadPatientState,
  NOTHING_STORED_FINGERPRINT,
  readStoredPatientState,
  recordRecoverySession,
  removePocketItemWithUndo,
  restorePocketItem,
  saveClinicLine,
  savePatientState,
  upsertPocketItem,
} from "../../src/patient/store/patientStore.ts";

describe("local-first patientStore (IndexedDB via storageAdapter)", () => {
  it("persists pocket items (pinning at most 3 while moving older pins quietly to shelf), PersonalResource, clinic line, and recovery records without login", async () => {
    const storage = createIndexedDbStorage({ namespace: "patient-test-1", indexedDB: new IDBFactory() });
    let state = createEmptyPatientState(1_000);

    // Pin 4 items -> newest 3 stay pinned, oldest moves quietly to shelf (never deleted!)
    state = upsertPocketItem(state, { origin: "own", ifCondition: "条件1", thenAction: "一手1", pinnedInPocket: true }, 1_001);
    state = upsertPocketItem(state, { origin: "own", ifCondition: "条件2", thenAction: "一手2", pinnedInPocket: true }, 1_002);
    state = upsertPocketItem(state, { origin: "own", ifCondition: "条件3", thenAction: "一手3", pinnedInPocket: true }, 1_003);
    state = upsertPocketItem(state, { origin: "own", ifCondition: "条件4", thenAction: "一手4", pinnedInPocket: true }, 1_004);

    expect(state.pocketItems).toHaveLength(4);
    expect(state.pocketItems.filter((item) => item.pinnedInPocket)).toHaveLength(3);
    expect(state.pocketItems.find((item) => item.ifCondition === "条件1")?.pinnedInPocket).toBe(false);

    const addedRes = addPersonalResource(
      state,
      { kind: "joy", title: "好きな曲の一番だけ聴く", whenUseful: "夕方に疲れたとき", fallbackAlternative: "窓の外を見る" },
      1_005,
    );
    expect(addedRes.ok).toBe(true);
    if (!addedRes.ok) {
      throw new Error("expected valid personal resource");
    }

    // 空の欄は、画面の欄の名前で知らせる（「title が必要です。」のような開発用の名前を出さない・B-1）
    const blankTitle = addPersonalResource(state, { kind: "joy", title: "  ", whenUseful: "夕方に疲れたとき" }, 1_005);
    expect(blankTitle).toEqual({ ok: false, error: "「支えの名前」を入れてください（例：好きな曲、駅裏の静かなベンチ）。" });
    const blankWhen = addPersonalResource(state, { kind: "joy", title: "好きな曲", whenUseful: "" }, 1_005);
    expect(blankWhen).toEqual({ ok: false, error: "「いつ・どんなときに助かるか」を入れてください。" });
    state = addedRes.value;
    state = saveClinicLine(state, "最近、眠気が強くて薬の相談をしたいです。", "診察用メモ", 1_006);
    state = recordRecoverySession(state, "今日は深呼吸して閉じた", 1_007);

    const saved = await savePatientState(storage, state);
    expect(saved.ok).toBe(true);

    const reloaded = await loadPatientState(storage, 2_000);
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) {
      expect(reloaded.value.pocketItems).toHaveLength(4);
      expect(reloaded.value.personalResources[0]?.origin).toBe("personal_resource");
      expect(reloaded.value.clinicLine?.text).toBe("最近、眠気が強くて薬の相談をしたいです。");
      expect(reloaded.value.recoveryRecords).toHaveLength(1);
    }

    const exported = exportPatientStateJson(state);
    expect(exported).toContain("好きな曲の一番だけ聴く");

    const cleared = await clearPatientState(storage);
    expect(cleared.ok).toBe(true);
    const afterClear = await loadPatientState(storage, 3_000);
    expect(afterClear.ok).toBe(true);
    if (afterClear.ok) {
      expect(afterClear.value.pocketItems).toEqual([]);
      expect(afterClear.value.personalResources).toEqual([]);
    }
    storage.close();
  });

  it("reports storage unavailability transparently instead of silently dropping data", async () => {
    const unavailable = createIndexedDbStorage({ namespace: "patient-unavail", indexedDB: null });
    const res = await savePatientState(unavailable, createEmptyPatientState(1_000));
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("unavailable");
    }
  });

  it("undoes only the deleted pocket line next to its old neighbour, without rolling back changes made in between (A-6)", () => {
    let st = createEmptyPatientState(1_000);
    st = upsertPocketItem(st, { origin: "own", ifCondition: "条件A", thenAction: "一手A", pinnedInPocket: false }, 1_001);
    st = upsertPocketItem(st, { origin: "own", ifCondition: "条件B", thenAction: "一手B", pinnedInPocket: false }, 1_002);
    st = upsertPocketItem(st, { origin: "own", ifCondition: "条件C", thenAction: "一手C", pinnedInPocket: false }, 1_003);
    expect(st.pocketItems.map((item) => item.thenAction)).toEqual(["一手C", "一手B", "一手A"]);
    const target = st.pocketItems.find((item) => item.thenAction === "一手B");
    if (target === undefined) {
      throw new Error("missing pocket item B");
    }

    const removed = removePocketItemWithUndo(st, target.id, 1_004);
    expect(removed.next.pocketItems.map((item) => item.thenAction)).toEqual(["一手C", "一手A"]);
    if (removed.deleted === undefined) {
      throw new Error("expected undo information");
    }
    // 消したあとに、別の一文を足す（取り消しでこの変更を巻き戻さない）
    const changed = upsertPocketItem(removed.next, { origin: "own", ifCondition: "条件D", thenAction: "一手D", pinnedInPocket: false }, 1_005);
    const restored = restorePocketItem(changed, removed.deleted, 1_006);
    expect(restored.pocketItems.map((item) => item.thenAction)).toEqual(["一手D", "一手C", "一手B", "一手A"]);
    // 二度押しても増えない
    expect(restorePocketItem(restored, removed.deleted, 1_007)).toBe(restored);
    expect(removePocketItemWithUndo(restored, "no-such-id").deleted).toBeUndefined();
  });

  it("fingerprints only the content, so a tab can tell when another tab wrote something (A-6)", async () => {
    const base = upsertPocketItem(createEmptyPatientState(1_000), { origin: "own", ifCondition: "条件A", thenAction: "一手A", pinnedInPocket: true }, 1_001);
    // 開いた時刻や全体の更新時刻だけが違うときは、同じ中身
    expect(fingerprintPatientState({ ...base, lastVisitAt: 9_999, updatedAt: 8_888 })).toBe(fingerprintPatientState(base));
    // 項目の並び（キーの順）が違っても、同じ中身
    const reordered = JSON.parse(JSON.stringify({ updatedAt: base.updatedAt, pocketItems: base.pocketItems, schemaVersion: 1, personalResources: [], recoveryRecords: [], triedMixes: [], preferences: base.preferences })) as typeof base;
    expect(fingerprintPatientState(reordered)).toBe(fingerprintPatientState(base));
    // 中身が変われば、目印も変わる
    const changed = upsertPocketItem(base, { origin: "own", ifCondition: "条件B", thenAction: "一手B", pinnedInPocket: false }, 1_002);
    expect(fingerprintPatientState(changed)).not.toBe(fingerprintPatientState(base));
    expect(fingerprintPatientState(undefined)).toBe(NOTHING_STORED_FINGERPRINT);

    // 端末に何もないときは undefined を返し、空の記録を作り出さない
    const storage = createIndexedDbStorage({ namespace: "pat-fp", indexedDB: new IDBFactory() });
    const empty = await readStoredPatientState(storage);
    expect(empty.ok && empty.value === undefined).toBe(true);
    await savePatientState(storage, base);
    const stored = await readStoredPatientState(storage);
    expect(stored.ok ? fingerprintPatientState(stored.value) : "").toBe(fingerprintPatientState(base));
    storage.close();
  });
});

describe("zero-knowledge E2E encryptedSync (cryptoAdapter + syncAdapter)", () => {
  it("encrypts client-side so transport never sees plaintext, unlocks with passphrase or recovery key, and supports cloud wipe + local reinit", async () => {
    const transport = createMemorySyncTransport();
    let local = createEmptyPatientState(5_000);
    local = upsertPocketItem(local, { origin: "own", ifCondition: "電話が鳴ったら", thenAction: "一呼吸おいて出る", pinnedInPocket: true }, 5_001);
    const resAdd = addPersonalResource(local, { kind: "place", title: "駅裏の静かなベンチ", whenUseful: "人混みがつらいとき" }, 5_002);
    if (!resAdd.ok) {
      throw new Error("addPersonalResource failed");
    }
    local = resAdd.value;

    const setup = await setupEncryptedSync({
      nickname: "komorebi-user",
      passphrase: "quiet-atelier-passphrase-42",
      snapshot: local,
      transport,
      nowMs: 5_010,
    });
    expect(setup.ok).toBe(true);
    if (!setup.ok) {
      throw new Error(`setup failed: ${setup.error}`);
    }
    expect(setup.value.recoveryKey).toMatch(/^[0-9A-Z]{5}(?:-[0-9A-Z]{5}){7}$/u);

    // Inspect raw stored cloud blob: MUST NOT contain any plaintext from pocket or PersonalResource!
    const rawVault = await transport.getVault("komorebi-user");
    expect(rawVault.ok).toBe(true);
    if (rawVault.ok && rawVault.value !== undefined) {
      const serialized = JSON.stringify(rawVault.value);
      expect(serialized).not.toContain("駅裏の静かなベンチ");
      expect(serialized).not.toContain("電話が鳴ったら");
      expect(serialized).not.toContain("quiet-atelier-passphrase-42");
      expect(serialized).not.toContain(setup.value.recoveryKey);
    }

    // Update locally and push encrypted snapshot
    const updated = saveClinicLine(local, "薬の眠気について相談したいです。", undefined, 5_020);
    const pushed = await pushEncryptedSnapshot({
      nickname: "komorebi-user",
      dataKey: setup.value.dataKey,
      keyring: setup.value.keyring,
      snapshot: updated,
      transport,
      nowMs: 5_021,
    });
    expect(pushed.ok).toBe(true);

    // Another device pulls and decrypts with passphrase
    const pulledByPass = await pullAndDecryptSnapshot({
      nickname: "komorebi-user",
      secret: { kind: "passphrase", passphrase: "quiet-atelier-passphrase-42" },
      transport,
    });
    expect(pulledByPass.ok).toBe(true);
    if (pulledByPass.ok) {
      expect(pulledByPass.value.snapshot.clinicLine?.text).toBe("薬の眠気について相談したいです。");
      expect(pulledByPass.value.snapshot.personalResources[0]?.title).toBe("駅裏の静かなベンチ");
    }

    // Also unlocks with one-time recovery key
    const pulledByRecovery = await pullAndDecryptSnapshot({
      nickname: "komorebi-user",
      secret: { kind: "recoveryKey", recoveryKey: setup.value.recoveryKey },
      transport,
    });
    expect(pulledByRecovery.ok).toBe(true);

    // Wrong passphrase fails cleanly
    const wrong = await pullAndDecryptSnapshot({
      nickname: "komorebi-user",
      secret: { kind: "passphrase", passphrase: "wrong-passphrase-999" },
      transport,
    });
    expect(wrong.ok).toBe(false);

    // Lost-key flow: wipe cloud vault and re-initialize from local snapshot with a new passphrase
    const reinit = await resetCloudVaultAndReinit({
      nickname: "komorebi-user",
      newPassphrase: "brand-new-atelier-pass-88",
      localSnapshot: updated,
      transport,
      nowMs: 6_000,
    });
    expect(reinit.ok).toBe(true);
    const pulledAfterReset = await pullAndDecryptSnapshot({
      nickname: "komorebi-user",
      secret: { kind: "passphrase", passphrase: "brand-new-atelier-pass-88" },
      transport,
    });
    expect(pulledAfterReset.ok).toBe(true);
  }, 20_000);

  it("never deletes sync data before the new key can be made, and never overwrites a used nickname without being asked (A-6)", async () => {
    const transport = createMemorySyncTransport();
    const local = upsertPocketItem(createEmptyPatientState(7_000), { origin: "own", ifCondition: "朝つらいとき", thenAction: "窓を開ける", pinnedInPocket: true }, 7_001);
    const first = await setupEncryptedSync({ nickname: "keep-me", passphrase: "first-quiet-pass-01", snapshot: local, transport, nowMs: 7_010 });
    if (!first.ok) {
      throw new Error(`setup failed: ${first.error}`);
    }
    const vaultBefore = await transport.getVault("keep-me");
    const keyringBefore = vaultBefore.ok ? JSON.stringify(vaultBefore.value?.keyring) : "";

    // 合言葉が空・弱いときは、作り直しでも何も消さない
    for (const weak of ["", "   ", "aaaaaaaa", "short"]) {
      const reset = await resetCloudVaultAndReinit({ nickname: "keep-me", newPassphrase: weak, localSnapshot: local, transport });
      expect(reset.ok ? "ok" : reset.error).toBe("weak_passphrase");
    }
    const stillThere = await pullAndDecryptSnapshot({ nickname: "keep-me", secret: { kind: "passphrase", passphrase: "first-quiet-pass-01" }, transport });
    expect(stillThere.ok).toBe(true);

    // 同じニックネームで始め直そうとしても、黙って上書きしない
    const again = await setupEncryptedSync({ nickname: "keep-me", passphrase: "second-quiet-pass-02", snapshot: createEmptyPatientState(7_100), transport });
    expect(again.ok ? "ok" : again.error).toBe("vault_exists");
    const vaultAfter = await transport.getVault("keep-me");
    expect(vaultAfter.ok ? JSON.stringify(vaultAfter.value?.keyring) : "").toBe(keyringBefore);

    // 本人が「前のデータを消して始める」と選んだときだけ置き換える
    const replaced = await setupEncryptedSync({
      nickname: "keep-me",
      passphrase: "second-quiet-pass-02",
      snapshot: createEmptyPatientState(7_200),
      transport,
      replaceExisting: true,
    });
    expect(replaced.ok).toBe(true);
    const oldPass = await pullAndDecryptSnapshot({ nickname: "keep-me", secret: { kind: "passphrase", passphrase: "first-quiet-pass-01" }, transport });
    expect(oldPass.ok ? "ok" : oldPass.error).toBe("wrong_secret");
  }, 20_000);

  it("keeps default unconfigured cloud sync transport safely disconnected (Ask first)", async () => {
    const unconfigured = createUnconfiguredSyncTransport();
    const res = await unconfigured.getVault("anyone");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("not_configured");
    }
  });
});
