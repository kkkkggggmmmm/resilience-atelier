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
  loadPatientState,
  recordRecoverySession,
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

  it("keeps default unconfigured cloud sync transport safely disconnected (Ask first)", async () => {
    const unconfigured = createUnconfiguredSyncTransport();
    const res = await unconfigured.getVault("anyone");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("not_configured");
    }
  });
});
