// W01 (TDD): Remote-dedicated sync contract, Web Crypto v2 AAD, canonical idempotency,
// CAS optimistic locking, atomic reset/delete + session revocation, tombstones, recovery epoch,
// unknown_commit reconciliation, manual conflict preservation, and zero-leak anonymous metrics.
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createEncryptedExportBundle,
  createKeyring,
  createKeyringV2,
  decryptJsonV2,
  encodeCanonicalAad,
  encryptJson,
  encryptJsonV2,
  isStrongRemotePassphrase,
  migrateV1ToV2InDevice,
  openEncryptedExportBundle,
  unlockKeyringV2,
  type VaultAadScope,
} from "../../src/adapters/cryptoAdapter.ts";
import {
  createUnconfiguredRemoteSyncTransport,
  generateMutationId,
  incrementRevision,
  isValidUuid,
  MAX_PG_BIGINT,
  type RemoteSyncTransport,
} from "../../src/adapters/remoteSyncAdapter.ts";
import { SYNC_ENVELOPE_CONTEXT } from "../../src/patient/store/encryptedSync.ts";
import {
  addPersonalResource,
  createEmptyPatientState,
  parsePatientStateSnapshot,
  saveClinicLine,
  upsertPocketItem,
} from "../../src/patient/store/patientStore.ts";
import {
  checkRemoteAuthSession,
  initializeRemoteVault,
  pushRemoteVaultCas,
  reconcileUnknownCommit,
  resetRemoteVaultAtomic,
  resolveConflictManually,
  unlockRemoteVault,
} from "../../src/patient/store/remoteSyncStateMachine.ts";
import { canonicalJson, computeNormalizedMutationDigest } from "../../sync-api/canonical.ts";
import {
  createInProcessRemoteSyncTransport,
  createSyncApiHandler,
  createSyncMemoryRateLimiter,
  SESSION_COOKIE_NAME,
} from "../../sync-api/handler.ts";
import { createMemorySyncStoreFixture } from "../../sync-api/memoryStore.ts";
import type { SyncMetricEvent } from "../../sync-api/types.ts";

const APP = "resilience-atelier";
const ENV = "local-w01";
const ORIGIN = "https://patient.local.test";
const ETAG_SECRET = "local-w01-test-etag-secret-do-not-use-in-prod";
const STRONG_PASS_A = "quiet-cedar-morning-lantern-42";
const STRONG_PASS_B = "silver-harbor-winter-pebble-97";

function makeSampleSnapshot(label: string, nowMs: number) {
  let snap = createEmptyPatientState(nowMs);
  snap = upsertPocketItem(snap, { origin: "own", ifCondition: `${label}で焦ったら`, thenAction: "まず一呼吸おく", pinnedInPocket: true }, nowMs + 1);
  const added = addPersonalResource(snap, { kind: "place", title: `${label}の静かなベンチ`, whenUseful: "疲れたとき" }, nowMs + 2);
  if (!added.ok) throw new Error("sample resource failed");
  return saveClinicLine(added.value, `${label}の相談メモ`, "補足", nowMs + 3);
}

describe("W01 Web Crypto v2 AAD, strong passphrase, BIGINT revision, migration & encrypted export", () => {
  it("enforces strong passphrase policy (>=15 chars, rejects weak/common/padded phrases) and unambiguous canonical AAD", () => {
    expect(isStrongRemotePassphrase("short-12")).toBe(false);
    expect(isStrongRemotePassphrase("password1234567")).toBe(false);
    expect(isStrongRemotePassphrase("   password   ")).toBe(false);
    expect(isStrongRemotePassphrase("     qwerty     ")).toBe(false);
    expect(isStrongRemotePassphrase("aaaaaaaaaaaaaaaa")).toBe(false);
    expect(isStrongRemotePassphrase("ab ab ab ab ab ab")).toBe(false);
    expect(isStrongRemotePassphrase("my-secret-password-99")).toBe(false);
    expect(isStrongRemotePassphrase(STRONG_PASS_A)).toBe(true);

    // Canonical AAD never collides across field boundaries
    const a = new TextDecoder().decode(encodeCanonicalAad(["a/b", "c"]));
    const b = new TextDecoder().decode(encodeCanonicalAad(["a", "b/c"]));
    expect(a).not.toBe(b);
  });

  it("handles BIGINT revisions strictly as positive decimal strings beyond Number.MAX_SAFE_INTEGER and fails closed on overflow", () => {
    const beyondSafe = incrementRevision("9007199254740993");
    expect(beyondSafe).toEqual({ ok: true, value: "9007199254740994" });

    const overflow = incrementRevision(MAX_PG_BIGINT.toString(10));
    expect(overflow).toEqual({ ok: false, error: "revision_overflow" });

    expect(incrementRevision("0")).toEqual({ ok: false, error: "invalid_revision" });
    expect(incrementRevision("-1")).toEqual({ ok: false, error: "invalid_revision" });
  });

  it("binds KeyringV2 and EncryptedEnvelopeV2 to app/env/vaultId/generation/context/revision and rejects swaps or abnormal KDF iterations before KDF", async () => {
    const scope: VaultAadScope = { app: APP, env: ENV, vaultId: randomUUID(), generation: randomUUID() };
    const created = await createKeyringV2(STRONG_PASS_A, scope);
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error);

    const sealed = await encryptJsonV2(created.value.dataKey, { hello: "quiet" }, { scope, context: SYNC_ENVELOPE_CONTEXT, revision: "1" });
    expect(sealed.ok).toBe(true);
    if (!sealed.ok) throw new Error(sealed.error);

    // Swapping scope/revision/context fails
    const swappedEnv = await unlockKeyringV2(created.value.keyring, { kind: "passphrase", passphrase: STRONG_PASS_A }, { ...scope, env: "prod" });
    expect(swappedEnv).toEqual({ ok: false, error: "scope_mismatch" });

    // Tampered iterations (DoS/downgrade) rejected strictly before KDF
    const tamperedIter = {
      ...created.value.keyring,
      passphrase: { ...created.value.keyring.passphrase, iterations: 9_999_999 },
    };
    const fastRejectStart = Date.now();
    const iterRes = await unlockKeyringV2(tamperedIter, { kind: "passphrase", passphrase: STRONG_PASS_A }, scope);
    expect(iterRes).toEqual({ ok: false, error: "invalid_keyring" });
    expect(Date.now() - fastRejectStart).toBeLessThan(200);

    // Unknown version rejected before KDF
    const unknownVer = await unlockKeyringV2({ ...created.value.keyring, version: 99 }, { kind: "passphrase", passphrase: STRONG_PASS_A }, scope);
    expect(unknownVer).toEqual({ ok: false, error: "unsupported_version" });

    // Envelope revision tamper fails both metadata check and GCM AAD tag check
    const revMismatch = await decryptJsonV2(created.value.dataKey, sealed.value, { scope, context: SYNC_ENVELOPE_CONTEXT, revision: "2" });
    expect(revMismatch).toEqual({ ok: false, error: "revision_mismatch" });

    const forgedRev = { ...sealed.value, revision: "2" };
    const forgedDecrypt = await decryptJsonV2(created.value.dataKey, forgedRev, { scope, context: SYNC_ENVELOPE_CONTEXT, revision: "2" });
    expect(forgedDecrypt).toEqual({ ok: false, error: "decrypt_failed" });
  }, 20_000);

  it("migrates local v1 -> v2 safely in-device with roundtrip verification and supports separate encrypted export/import", async () => {
    const original = makeSampleSnapshot("移行前", 10_000);
    const v1Kr = await createKeyring("legacy-local-pass-88");
    if (!v1Kr.ok) throw new Error(v1Kr.error);
    const v1Env = await encryptJson(v1Kr.value.dataKey, original, SYNC_ENVELOPE_CONTEXT);
    if (!v1Env.ok) throw new Error(v1Env.error);

    const targetScope: VaultAadScope = { app: APP, env: ENV, vaultId: randomUUID(), generation: randomUUID() };
    const migrated = await migrateV1ToV2InDevice({
      v1Keyring: v1Kr.value.keyring,
      v1Envelope: v1Env.value,
      v1Secret: { kind: "passphrase", passphrase: "legacy-local-pass-88" },
      v1Context: SYNC_ENVELOPE_CONTEXT,
      newPassphrase: STRONG_PASS_A,
      targetScope,
      targetContext: SYNC_ENVELOPE_CONTEXT,
      parseSnapshot: parsePatientStateSnapshot,
    });
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) throw new Error(migrated.error);
    expect(migrated.value.verifiedSnapshot.clinicLine?.text).toBe("移行前の相談メモ");
    expect(JSON.stringify(migrated.value.envelope)).not.toContain("移行前の静かなベンチ");

    // Portable encrypted export/import (separate from plaintext JSON export)
    const exported = await createEncryptedExportBundle({ passphrase: STRONG_PASS_B, payload: original });
    expect(exported.ok).toBe(true);
    if (!exported.ok) throw new Error(exported.error);
    expect(JSON.stringify(exported.value.bundle)).not.toContain("移行前の相談メモ");

    const reopened = await openEncryptedExportBundle({
      rawBundle: exported.value.bundle,
      secret: { kind: "recoveryKey", recoveryKey: exported.value.recoveryKey },
      parseSnapshot: parsePatientStateSnapshot,
    });
    expect(reopened.ok).toBe(true);
    if (reopened.ok) {
      expect(reopened.value.personalResources[0]?.title).toBe("移行前の静かなベンチ");
    }
  }, 30_000);
});

describe("W01 RemoteSyncTransport HTTP contract, BOLA/CSRF/CAS/Idempotency, atomic reset/delete & unknown_commit", () => {
  it("keeps default remote transport safely unconfigured (Ask first)", async () => {
    const transport = createUnconfiguredRemoteSyncTransport();
    expect(await transport.session()).toEqual({ ok: false, error: "not_configured" });
    expect(await transport.getVault()).toEqual({ ok: false, error: "not_configured" });
  });

  it("blocks unauthenticated, CSRF/Origin mismatch, BOLA client-supplied subject, missing preconditions, oversize body, and rate limits with no-store headers", async () => {
    let clock = 1_700_000_000_000;
    const metrics: SyncMetricEvent[] = [];
    const store = createMemorySyncStoreFixture("epoch-1");
    store.seedSession({ token: "tok-a", csrfToken: "csrf-a", app: APP, env: ENV, subject: "sub-alice", nowMs: clock });
    store.seedSession({ token: "tok-b", csrfToken: "csrf-b", app: APP, env: ENV, subject: "sub-bob", nowMs: clock });

    const handler = createSyncApiHandler({
      app: APP,
      env: ENV,
      allowedOrigin: ORIGIN,
      etagSecret: ETAG_SECRET,
      store,
      rateLimiter: createSyncMemoryRateLimiter({ maxRequests: 25, windowMs: 60_000 }),
      now: () => clock,
      onMetric: (ev) => {
        metrics.push(ev);
      },
    });

    // 1. Unauthenticated GET /vault -> 401 + Cache-Control: no-store
    const unauth = await handler.fetch(new Request(`${ORIGIN}/api/v1/vault`));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("cache-control")).toBe("no-store");

    // 2. Wrong Origin / CSRF -> 403
    const badOrigin = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: { origin: "https://evil.example", cookie: `${SESSION_COOKIE_NAME}=tok-a`, "x-csrf-token": "csrf-a" },
      }),
    );
    expect(badOrigin.status).toBe(403);

    const badCsrf = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: { origin: ORIGIN, cookie: `${SESSION_COOKIE_NAME}=tok-a`, "x-csrf-token": "wrong-csrf" },
      }),
    );
    expect(badCsrf.status).toBe(403);

    // 3. Missing If-None-Match on POST /vault -> 428
    const noPrecond = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-a`,
          "x-csrf-token": "csrf-a",
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(noPrecond.status).toBe(428);

    // 4. Client-supplied subject / accountId / nickname rejected (BOLA defense)
    const bolaAttempt = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-a`,
          "x-csrf-token": "csrf-a",
          "if-none-match": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({ subject: "sub-bob", vaultId: randomUUID() }),
      }),
    );
    expect(bolaAttempt.status).toBe(400);

    // 5. Non-JSON Content-Type -> 415
    const badMedia = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-a`,
          "x-csrf-token": "csrf-a",
          "if-none-match": "*",
          "content-type": "text/plain",
        },
        body: "plain",
      }),
    );
    expect(badMedia.status).toBe(415);

    // 6. Oversize body -> 413
    const huge = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-a`,
          "x-csrf-token": "csrf-a",
          "if-none-match": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({ pad: "x".repeat(600_000) }),
      }),
    );
    expect(huge.status).toBe(413);

    // 7. Cross-subject reservation hijacking blocked (403)
    const aliceReserve = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: { origin: ORIGIN, cookie: `${SESSION_COOKIE_NAME}=tok-a`, "x-csrf-token": "csrf-a" },
      }),
    );
    expect(aliceReserve.status).toBe(200);
    const { vaultId: aliceVaultId } = (await aliceReserve.json()) as { vaultId: string };
    const scope: VaultAadScope = { app: APP, env: ENV, vaultId: aliceVaultId, generation: randomUUID() };
    const kr = await createKeyringV2(STRONG_PASS_A, scope);
    if (!kr.ok) throw new Error(kr.error);
    const env = await encryptJsonV2(kr.value.dataKey, makeSampleSnapshot("bob", clock), { scope, context: SYNC_ENVELOPE_CONTEXT, revision: "1" });
    if (!env.ok) throw new Error(env.error);

    const bobSteal = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-b`,
          "x-csrf-token": "csrf-b",
          "if-none-match": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({ vaultId: aliceVaultId, mutationId: generateMutationId(), keyring: kr.value.keyring, envelope: env.value }),
      }),
    );
    expect(bobSteal.status).toBe(403);

    // 8. Anonymous metrics NEVER contain cookies, tokens, subjects, or secrets
    const serializedMetrics = JSON.stringify(metrics);
    expect(serializedMetrics).not.toContain("tok-a");
    expect(serializedMetrics).not.toContain("csrf-a");
    expect(serializedMetrics).not.toContain("sub-alice");
    expect(serializedMetrics).not.toContain(STRONG_PASS_A);
    clock += 1000;
  }, 20_000);

  it("enforces CAS conflict preservation (zero silent LWW), canonical idempotency 409 mismatch, atomic reset + session revocation, unknown_commit reconciliation, tombstone non-revival, and recovery epoch ETag invalidation", async () => {
    let clock = 1_700_100_000_000;
    const store = createMemorySyncStoreFixture("epoch-1");
    let activeToken = "tok-dev1";
    let activeCsrf = "csrf-dev1";
    let dropNext = false;

    store.seedSession({ token: activeToken, csrfToken: activeCsrf, app: APP, env: ENV, subject: "sub-alice", nowMs: clock });
    store.seedSession({ token: "tok-dev2", csrfToken: "csrf-dev2", app: APP, env: ENV, subject: "sub-alice", nowMs: clock });

    const handler = createSyncApiHandler({
      app: APP,
      env: ENV,
      allowedOrigin: ORIGIN,
      etagSecret: ETAG_SECRET,
      store,
      rateLimiter: createSyncMemoryRateLimiter({ maxRequests: 100, windowMs: 60_000 }),
      now: () => clock,
    });

    const transportDev1 = createInProcessRemoteSyncTransport({
      handler,
      origin: ORIGIN,
      getAuthHeaders: () => ({ cookie: `${SESSION_COOKIE_NAME}=${activeToken}`, csrfToken: activeCsrf }),
      dropNextResponse: () => {
        if (dropNext) {
          dropNext = false;
          return true;
        }
        return false;
      },
    });
    const transportDev2 = createInProcessRemoteSyncTransport({
      handler,
      origin: ORIGIN,
      getAuthHeaders: () => ({ cookie: `${SESSION_COOKIE_NAME}=tok-dev2`, csrfToken: "csrf-dev2" }),
    });

    // 1. Auth check separated from decryption
    const authCheck = await checkRemoteAuthSession(transportDev1);
    expect(authCheck.ok).toBe(true);
    if (!authCheck.ok || authCheck.value.phase !== "authenticated_locked") throw new Error("expected authenticated_locked");
    expect(authCheck.value.hasRemoteVault).toBe(false);

    // 2. Initialize vault via reserved vaultId
    const snap1 = makeSampleSnapshot("端末1初期", clock);
    const init = await initializeRemoteVault({
      transport: transportDev1,
      config: { app: APP, env: ENV },
      authSession: authCheck.value.authSession,
      passphrase: STRONG_PASS_A,
      localSnapshot: snap1,
    });
    expect(init.ok).toBe(true);
    if (!init.ok || init.value.phase !== "unlocked_synced") throw new Error("expected unlocked_synced");
    expect(init.value.vault.stamp.revision).toBe("1");

    // 3. Device 2 logs in & unlocks separately with passphrase
    const auth2 = await checkRemoteAuthSession(transportDev2);
    if (!auth2.ok || auth2.value.phase !== "authenticated_locked") throw new Error("expected auth2");
    const unlocked2 = await unlockRemoteVault({
      transport: transportDev2,
      config: { app: APP, env: ENV },
      authSession: auth2.value.authSession,
      secret: { kind: "passphrase", passphrase: STRONG_PASS_A },
    });
    expect(unlocked2.ok).toBe(true);
    if (!unlocked2.ok) throw new Error(unlocked2.error);

    // 4. Device 1 pushes revision 2; Device 2 attempts push with stale ETag -> 412 conflict_detected (BOTH preserved!)
    const snapDev1Updated = makeSampleSnapshot("端末1更新", clock + 100);
    const push1 = await pushRemoteVaultCas({
      transport: transportDev1,
      config: { app: APP, env: ENV },
      vault: init.value.vault,
      localSnapshot: snapDev1Updated,
    });
    expect(push1.ok).toBe(true);
    if (!push1.ok || push1.value.phase !== "unlocked_synced") throw new Error("push1 failed");
    expect(push1.value.vault.stamp.revision).toBe("2");

    const snapDev2Updated = makeSampleSnapshot("端末2独自編集", clock + 200);
    const push2Conflict = await pushRemoteVaultCas({
      transport: transportDev2,
      config: { app: APP, env: ENV },
      vault: unlocked2.value.state.vault,
      localSnapshot: snapDev2Updated,
    });
    expect(push2Conflict.ok).toBe(true);
    if (!push2Conflict.ok || push2Conflict.value.phase !== "conflict_detected") throw new Error("expected conflict_detected");
    expect(push2Conflict.value.conflict.localSnapshot.clinicLine?.text).toBe("端末2独自編集の相談メモ");
    expect(push2Conflict.value.conflict.remoteSnapshot.clinicLine?.text).toBe("端末1更新の相談メモ");

    // 5. Manual resolution writes revision 3 cleanly
    const resolved = await resolveConflictManually({
      transport: transportDev2,
      config: { app: APP, env: ENV },
      vault: push2Conflict.value.vault,
      conflict: push2Conflict.value.conflict,
      chosenSnapshot: snapDev2Updated,
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok || resolved.value.phase !== "unlocked_synced") throw new Error("resolve failed");
    expect(resolved.value.vault.stamp.revision).toBe("3");

    // 6. Idempotency replay & 409 payload mismatch (canonical JSON key-order invariance)
    const digestA = computeNormalizedMutationDigest({ operation: "put", precondition: '"e"', payload: { b: 2, a: 1 } });
    const digestB = computeNormalizedMutationDigest({ operation: "put", precondition: '"e"', payload: { a: 1, b: 2 } });
    expect(digestA).toBe(digestB);
    expect(canonicalJson({ z: 1, a: 2 })).toBe('{"a":2,"z":1}');

    const rev4Scope: VaultAadScope = {
      app: APP,
      env: ENV,
      vaultId: resolved.value.vault.stamp.vaultId,
      generation: resolved.value.vault.stamp.generation,
    };
    const env4a = await encryptJsonV2(resolved.value.vault.dataKey, snapDev2Updated, { scope: rev4Scope, context: SYNC_ENVELOPE_CONTEXT, revision: "4" });
    const env4b = await encryptJsonV2(resolved.value.vault.dataKey, snapDev1Updated, { scope: rev4Scope, context: SYNC_ENVELOPE_CONTEXT, revision: "4" });
    if (!env4a.ok || !env4b.ok) throw new Error("env4 failed");
    const fixedMutId = generateMutationId();
    const put4First = await transportDev2.putVault({ ifMatch: resolved.value.vault.stamp.etag, mutationId: fixedMutId, envelope: env4a.value });
    expect(put4First.ok).toBe(true);
    const put4Replay = await transportDev2.putVault({ ifMatch: resolved.value.vault.stamp.etag, mutationId: fixedMutId, envelope: env4a.value });
    expect(put4Replay).toEqual(put4First);
    const put4Mismatch = await transportDev2.putVault({ ifMatch: resolved.value.vault.stamp.etag, mutationId: fixedMutId, envelope: env4b.value });
    expect(put4Mismatch).toEqual({ ok: false, error: "idempotency_mismatch" });
    if (!put4First.ok) throw new Error("put4 failed");

    // 7. Rollback failure injection leaves vault intact
    store.injectNextWriteFailure();
    const env5 = await encryptJsonV2(resolved.value.vault.dataKey, snapDev2Updated, { scope: rev4Scope, context: SYNC_ENVELOPE_CONTEXT, revision: "5" });
    if (!env5.ok) throw new Error("env5 failed");
    const failedWrite = await transportDev2.putVault({ ifMatch: put4First.value.etag, mutationId: generateMutationId(), envelope: env5.value });
    expect(failedWrite).toEqual({ ok: false, error: "storage_error" });
    const afterRollback = await transportDev2.getVault();
    expect(afterRollback.ok && afterRollback.value.revision).toBe("4");

    // 8. Step-up check (>5 min old fails with reauth_required)
    clock += 6 * 60 * 1000;
    const staleReset = await resetRemoteVaultAtomic({
      transport: transportDev1,
      config: { app: APP, env: ENV },
      currentStamp: put4First.value,
      newPassphrase: STRONG_PASS_B,
      localSnapshot: snapDev2Updated,
    });
    expect(staleReset).toEqual({ ok: false, error: "reauth_required" });

    // 9. Fresh step-up + lost-response (unknown_commit) on atomic reset -> ALL sessions revoked -> re-auth + receipt reconciliation!
    activeToken = "tok-stepup";
    activeCsrf = "csrf-stepup";
    store.seedSession({ token: activeToken, csrfToken: activeCsrf, app: APP, env: ENV, subject: "sub-alice", nowMs: clock, stepUpAuthAtMs: clock });
    dropNext = true;
    const droppedReset = await resetRemoteVaultAtomic({
      transport: transportDev1,
      config: { app: APP, env: ENV },
      currentStamp: put4First.value,
      newPassphrase: STRONG_PASS_B,
      localSnapshot: snapDev2Updated,
    });
    expect(droppedReset.ok).toBe(true);
    if (!droppedReset.ok || droppedReset.value.outcome !== "unknown_commit") throw new Error("expected unknown_commit");

    // Old sessions (dev1 AND dev2) are BOTH revoked atomically!
    expect(await transportDev1.getVault()).toEqual({ ok: false, error: "unauthenticated" });
    expect(await transportDev2.getVault()).toEqual({ ok: false, error: "unauthenticated" });
    expect(await transportDev1.getMutationReceipt(droppedReset.value.pending.mutationId)).toEqual({ ok: false, error: "unauthenticated" });

    // Re-authenticate as sub-alice and reconcile receipt against latest GET
    activeToken = "tok-reauth";
    activeCsrf = "csrf-reauth";
    store.seedSession({ token: activeToken, csrfToken: activeCsrf, app: APP, env: ENV, subject: "sub-alice", nowMs: clock + 500, stepUpAuthAtMs: clock + 500 });
    const reconciled = await reconcileUnknownCommit({
      transport: transportDev1,
      mutationId: droppedReset.value.pending.mutationId,
    });
    expect(reconciled.ok).toBe(true);
    if (!reconciled.ok || reconciled.value.latestStamp === undefined) throw new Error("reconcile failed");
    expect(reconciled.value.matchesLatest).toBe(true);
    expect(reconciled.value.latestStamp.revision).toBe("5");

    // 10. Recovery epoch bump invalidates prior strong ETag (backup restore safety)
    await store.bumpRecoveryEpoch(APP, ENV, "epoch-2-restored");
    const staleEpochDelete = await transportDev1.deleteVault({
      ifMatch: reconciled.value.latestStamp.etag,
      mutationId: generateMutationId(),
    });
    expect(staleEpochDelete).toEqual({ ok: false, error: "conflict" });

    // 11. Fetch fresh ETag under epoch-2 -> permanent tombstone DELETE -> revokes sessions -> old vaultId cannot be revived, new vaultId can be created
    const freshVault = await transportDev1.getVault();
    if (!freshVault.ok) throw new Error(freshVault.error);
    const deleted = await transportDev1.deleteVault({ ifMatch: freshVault.value.etag, mutationId: generateMutationId() });
    expect(deleted.ok).toBe(true);
    expect(await transportDev1.getVault()).toEqual({ ok: false, error: "unauthenticated" });

    activeToken = "tok-post-delete";
    activeCsrf = "csrf-post-delete";
    store.seedSession({ token: activeToken, csrfToken: activeCsrf, app: APP, env: ENV, subject: "sub-alice", nowMs: clock + 1000 });
    expect(await transportDev1.getVault()).toEqual({ ok: false, error: "vault_not_found" });

    // New reservation produces brand-new vaultId (never reuses tombstoned vaultId)
    const nextAuth = await checkRemoteAuthSession(transportDev1);
    if (!nextAuth.ok || nextAuth.value.phase !== "authenticated_locked") throw new Error("expected nextAuth");
    const recreated = await initializeRemoteVault({
      transport: transportDev1,
      config: { app: APP, env: ENV },
      authSession: nextAuth.value.authSession,
      passphrase: STRONG_PASS_B,
      localSnapshot: snapDev2Updated,
    });
    expect(recreated.ok).toBe(true);
    if (!recreated.ok || recreated.value.phase !== "unlocked_synced") throw new Error("recreate failed");
    expect(recreated.value.vault.stamp.vaultId).not.toBe(freshVault.value.vaultId);
    expect(store.snapshotRawRows().vaults).toHaveLength(2);
  }, 40_000);

  it("blocks R01 P0/P1 vectors: metric path leaks, 429 rate limit, unknown keys, query strings, wrong url.origin, chunked oversize, uppercase UUID, tampered export scope, 412 rollback, unknown_commit recoveryKey loss, idle/absolute expiry, reservation expiry, and cross-subject receipts", async () => {
    // P1-3: strict lowercase UUID
    expect(isValidUuid("550E8400-E29B-41D4-A716-446655440000")).toBe(false);
    expect(isValidUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);

    // P1-5: tampered export scope rejected fast before PBKDF2
    const exported = await createEncryptedExportBundle({ passphrase: STRONG_PASS_A, payload: makeSampleSnapshot("exp", 5000) });
    if (!exported.ok) throw new Error(exported.error);
    const tamperedBundle = {
      ...exported.value.bundle,
      keyring: { ...exported.value.bundle.keyring, app: "evil-app" },
    };
    const t0 = Date.now();
    const tamperedOpen = await openEncryptedExportBundle({
      rawBundle: tamperedBundle,
      secret: { kind: "passphrase", passphrase: STRONG_PASS_A },
      parseSnapshot: parsePatientStateSnapshot,
    });
    expect(tamperedOpen).toEqual({ ok: false, error: "scope_mismatch" });
    expect(Date.now() - t0).toBeLessThan(200);

    // P0-4, P1-5, 429 rate limit, idle/absolute expiry, cross-subject receipt
    let clock = 1_700_200_000_000;
    const metrics: SyncMetricEvent[] = [];
    const store = createMemorySyncStoreFixture("epoch-1");
    store.seedSession({ token: "tok-a", csrfToken: "csrf-a", app: APP, env: ENV, subject: "sub-alice", nowMs: clock, expiresAtMs: clock + 120_000 });
    store.seedSession({ token: "tok-b", csrfToken: "csrf-b", app: APP, env: ENV, subject: "sub-bob", nowMs: clock, expiresAtMs: clock + 120_000 });
    const handler = createSyncApiHandler({
      app: APP,
      env: ENV,
      allowedOrigin: ORIGIN,
      etagSecret: ETAG_SECRET,
      store,
      rateLimiter: createSyncMemoryRateLimiter({ maxRequests: 6, windowMs: 60_000 }),
      now: () => clock,
      idleTimeoutMs: 10_000,
      reservationTtlMs: 5_000,
      onMetric: (ev) => {
        metrics.push(ev);
      },
    });

    // Wrong request URL origin -> 403
    const wrongUrlOrigin = await handler.fetch(new Request("https://evil.example/api/v1/session"));
    expect(wrongUrlOrigin.status).toBe(403);

    // Query params rejected -> 400
    const withQuery = await handler.fetch(new Request(`${ORIGIN}/api/v1/session?token=leak`));
    expect(withQuery.status).toBe(400);

    // P0-4: unknown path and mutationId NEVER leak into metrics.route!
    const secretMutId = "mut-sensitive-id-0123456789abcdef";
    await handler.fetch(
      new Request(`${ORIGIN}/api/v1/mutations/${secretMutId}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=tok-a` },
      }),
    );
    await handler.fetch(
      new Request(`${ORIGIN}/api/v1/secret-probe-path-xyz`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=tok-a` },
      }),
    );
    expect(metrics.some((m) => m.route === "GET /api/v1/mutations/:id")).toBe(true);
    expect(metrics.some((m) => m.route === "GET /unknown")).toBe(true);
    expect(JSON.stringify(metrics)).not.toContain(secretMutId);
    expect(JSON.stringify(metrics)).not.toContain("secret-probe-path-xyz");

    // Missing Origin and missing CSRF -> 403
    const noOrigin = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: { cookie: `${SESSION_COOKIE_NAME}=tok-a`, "x-csrf-token": "csrf-a" },
      }),
    );
    expect(noOrigin.status).toBe(403);

    // P1-5: Streaming chunked body > MAX_HTTP_BODY_BYTES -> 413 without buffering OOM
    const hugeStream = new ReadableStream<Uint8Array>({
      start(controller) {
        const chunk = new Uint8Array(200_000).fill(97);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const streamInit: RequestInit & { duplex: "half" } = {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie: `${SESSION_COOKIE_NAME}=tok-a`,
        "x-csrf-token": "csrf-a",
        "if-none-match": "*",
        "content-type": "application/json",
      },
      body: hugeStream,
      duplex: "half",
    };
    const streamRes = await handler.fetch(new Request(`${ORIGIN}/api/v1/vault`, streamInit));
    expect(streamRes.status).toBe(413);

    // P1-5: Unknown top-level key rejected -> 400
    const unknownKey = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-a`,
          "x-csrf-token": "csrf-a",
          "if-none-match": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({ vaultId: randomUUID(), mutationId: generateMutationId(), extraField: true }),
      }),
    );
    expect(unknownKey.status).toBe(400);

    // Real 429 rate_limited trigger (6th succeeds, 7th hits 429)!
    const sixthOk = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/session`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=tok-a` },
      }),
    );
    expect(sixthOk.status).toBe(200);
    const rateLimited = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/session`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=tok-a` },
      }),
    );
    expect(rateLimited.status).toBe(429);

    // Advance window -> idle timeout (>10s without activity) rejects bob with 401
    clock += 61_000;
    const idleExpired = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/session`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=tok-b` },
      }),
    );
    expect(idleExpired.status).toBe(401);

    // Fresh session + reservation expiry check + cross-subject mutation receipt & vault isolation check
    store.seedSession({ token: "tok-a2", csrfToken: "csrf-a2", app: APP, env: ENV, subject: "sub-alice", nowMs: clock, expiresAtMs: clock + 60_000 });
    store.seedSession({ token: "tok-b2", csrfToken: "csrf-b2", app: APP, env: ENV, subject: "sub-bob", nowMs: clock, expiresAtMs: clock + 60_000 });
    const resvResp = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: { origin: ORIGIN, cookie: `${SESSION_COOKIE_NAME}=tok-a2`, "x-csrf-token": "csrf-a2" },
      }),
    );
    const { vaultId: expiredVaultId } = (await resvResp.json()) as { vaultId: string };
    // Expire the reservation (TTL = 5s) while keeping session alive via touchSession
    clock += 3_000;
    await handler.fetch(new Request(`${ORIGIN}/api/v1/session`, { headers: { cookie: `${SESSION_COOKIE_NAME}=tok-a2` } }));
    clock += 3_000;
    const scopeExp: VaultAadScope = { app: APP, env: ENV, vaultId: expiredVaultId, generation: randomUUID() };
    const krExp = await createKeyringV2(STRONG_PASS_A, scopeExp);
    if (!krExp.ok) throw new Error(krExp.error);
    const envExp = await encryptJsonV2(krExp.value.dataKey, makeSampleSnapshot("exp", clock), { scope: scopeExp, context: SYNC_ENVELOPE_CONTEXT, revision: "1" });
    if (!envExp.ok) throw new Error(envExp.error);
    const expiredCreate = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-a2`,
          "x-csrf-token": "csrf-a2",
          "if-none-match": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({ vaultId: expiredVaultId, mutationId: generateMutationId(), keyring: krExp.value.keyring, envelope: envExp.value }),
      }),
    );
    expect(expiredCreate.status).toBe(403);

    // Alice creates vault cleanly; Bob cannot read Alice's vault or Alice's mutation receipt
    const resv2Resp = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: { origin: ORIGIN, cookie: `${SESSION_COOKIE_NAME}=tok-a2`, "x-csrf-token": "csrf-a2" },
      }),
    );
    const { vaultId: aliceLiveVaultId } = (await resv2Resp.json()) as { vaultId: string };
    const scopeLive: VaultAadScope = { app: APP, env: ENV, vaultId: aliceLiveVaultId, generation: randomUUID() };
    const krLive = await createKeyringV2(STRONG_PASS_A, scopeLive);
    if (!krLive.ok) throw new Error(krLive.error);
    const envLive = await encryptJsonV2(krLive.value.dataKey, makeSampleSnapshot("live", clock), { scope: scopeLive, context: SYNC_ENVELOPE_CONTEXT, revision: "1" });
    if (!envLive.ok) throw new Error(envLive.error);
    const aliceMutId = generateMutationId();
    const aliceCreated = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        method: "POST",
        headers: {
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-a2`,
          "x-csrf-token": "csrf-a2",
          "if-none-match": "*",
          "content-type": "application/json",
        },
        body: JSON.stringify({ vaultId: aliceLiveVaultId, mutationId: aliceMutId, keyring: krLive.value.keyring, envelope: envLive.value }),
      }),
    );
    expect(aliceCreated.status).toBe(201);
    const bobReadAliceVault = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault`, {
        headers: { "cf-connecting-ip": "203.0.113.20", cookie: `${SESSION_COOKIE_NAME}=tok-b2` },
      }),
    );
    expect(bobReadAliceVault.status).toBe(404);
    const bobReadAliceReceipt = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/mutations/${aliceMutId}`, {
        headers: { "cf-connecting-ip": "203.0.113.20", cookie: `${SESSION_COOKIE_NAME}=tok-b2` },
      }),
    );
    expect(bobReadAliceReceipt.status).toBe(404);
    const aliceReadOwnReceipt = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/mutations/${aliceMutId}`, {
        headers: { "cf-connecting-ip": "203.0.113.10", cookie: `${SESSION_COOKIE_NAME}=tok-a2` },
      }),
    );
    expect(aliceReadOwnReceipt.status).toBe(200);

    // P1-2: unknown_commit on reset preserves pendingRecoveryKey!
    // P1-1: malicious 412 returning lower revision is rejected (blocks rollback attack)!
    const vId = randomUUID();
    const gId = randomUUID();
    const sc: VaultAadScope = { app: APP, env: ENV, vaultId: vId, generation: gId };
    const krLocal = await createKeyringV2(STRONG_PASS_A, sc);
    if (!krLocal.ok) throw new Error(krLocal.error);
    const rolledBackEnv = await encryptJsonV2(krLocal.value.dataKey, makeSampleSnapshot("rollback", clock), { scope: sc, context: SYNC_ENVELOPE_CONTEXT, revision: "1" });
    if (!rolledBackEnv.ok) throw new Error(rolledBackEnv.error);

    const maliciousTransport: RemoteSyncTransport = {
      mode: "remote",
      session: () => Promise.resolve({ ok: false, error: "not_configured" }),
      reserveVaultId: () => Promise.resolve({ ok: false, error: "not_configured" }),
      getVault: () =>
        Promise.resolve({
          ok: true,
          value: {
            vaultId: vId,
            revision: "1",
            generation: gId,
            etag: '"fake-rollback-etag"',
            updatedAt: new Date(clock).toISOString(),
            keyring: krLocal.value.keyring,
            envelope: rolledBackEnv.value,
          },
        }),
      createVault: () => Promise.resolve({ ok: false, error: "unknown_commit" }),
      putVault: () => Promise.resolve({ ok: false, error: "conflict" }),
      resetVault: () => Promise.resolve({ ok: false, error: "unknown_commit" }),
      deleteVault: () => Promise.resolve({ ok: false, error: "network_error" }),
      getMutationReceipt: () => Promise.resolve({ ok: false, error: "vault_not_found" }),
    };

    const rollbackRes = await pushRemoteVaultCas({
      transport: maliciousTransport,
      config: { app: APP, env: ENV },
      vault: {
        authSession: { subject: "sub-alice", expiresAt: new Date(clock + 60_000).toISOString() },
        keyring: krLocal.value.keyring,
        dataKey: krLocal.value.dataKey,
        stamp: { vaultId: vId, revision: "5", generation: gId, etag: '"rev-5-etag"', updatedAt: new Date(clock).toISOString() },
      },
      localSnapshot: makeSampleSnapshot("local-v5", clock),
    });
    expect(rollbackRes).toEqual({ ok: false, error: "revision_mismatch" });

    const resetDropped = await resetRemoteVaultAtomic({
      transport: maliciousTransport,
      config: { app: APP, env: ENV },
      currentStamp: { vaultId: vId, revision: "5", generation: gId, etag: '"rev-5-etag"', updatedAt: new Date(clock).toISOString() },
      newPassphrase: STRONG_PASS_B,
      localSnapshot: makeSampleSnapshot("local-v5", clock),
    });
    expect(resetDropped.ok).toBe(true);
    if (resetDropped.ok && resetDropped.value.outcome === "unknown_commit") {
      expect(resetDropped.value.pending.pendingRecoveryKey).toBeDefined();
      expect(resetDropped.value.pending.pendingRecoveryKey?.length).toBeGreaterThanOrEqual(40);
    }
  }, 30_000);

  it("blocks unauthenticated cookie-rotation rate-limit bypass and rejects non-empty reserve bodies (H5 P1 remediation)", async () => {
    const store = createMemorySyncStoreFixture("epoch-h5");
    const clock = Date.UTC(2026, 11, 5, 16, 0, 0);
    const handler = createSyncApiHandler({
      app: APP,
      env: ENV,
      allowedOrigin: ORIGIN,
      etagSecret: ETAG_SECRET,
      store,
      now: () => clock,
      rateLimiter: createSyncMemoryRateLimiter({ maxRequests: 3, windowMs: 60_000 }),
    });
    store.seedSession({
      token: "tok-valid",
      csrfToken: "csrf-valid",
      app: APP,
      env: ENV,
      subject: "sub-alice-valid",
      nowMs: clock,
      expiresAtMs: clock + 120_000,
    });

    // Rotating bogus cookies from the same client IP must hit 429 on the 4th attempt (not split buckets!)
    const statuses: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await handler.fetch(
        new Request(`${ORIGIN}/api/v1/session`, {
          headers: {
            "cf-connecting-ip": "203.0.113.99",
            cookie: `${SESSION_COOKIE_NAME}=bogus-rotated-${String(i)}-${randomUUID()}`,
          },
        }),
      );
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 429]);

    // Legitimate authenticated caller from another IP still works, and non-empty reserve body is rejected with 400
    const badReserve = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.100",
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-valid`,
          "x-csrf-token": "csrf-valid",
          "content-type": "application/json",
        },
        body: JSON.stringify({ unexpected: true }),
      }),
    );
    expect(badReserve.status).toBe(400);

    const goodReserve = await handler.fetch(
      new Request(`${ORIGIN}/api/v1/vault/reserve`, {
        method: "POST",
        headers: {
          "cf-connecting-ip": "203.0.113.100",
          origin: ORIGIN,
          cookie: `${SESSION_COOKIE_NAME}=tok-valid`,
          "x-csrf-token": "csrf-valid",
        },
      }),
    );
    expect(goodReserve.status).toBe(200);
  });
});
