/**
 * クラウド同期専用の明示的なクライアント状態機械（W01 / U01）。
 * - 「ログイン認証（AuthenticatedSession.subject）」と「復号鍵（dataKey）」を完全に分離する。
 * - 既定状態は "disabled"（ローカル完結・無通信）。
 * - 412 競合時は両端末のローカル原本を保持し、手動比較・選択・再暗号化へ誘導（無条件 last-write-wins 禁止）。
 * - 応答喪失（unknown_commit）時は成功/失敗を断定せず、再認証後に receipt と最新 GET を突合する。
 */
import {
  createKeyringV2,
  decryptJsonV2,
  encryptJsonV2,
  unlockKeyringV2,
  type CryptoFailure,
  type KeyringV2,
  type UnlockSecret,
  type VaultAadScope,
} from "../../adapters/cryptoAdapter.ts";
import {
  compareRevisions,
  generateMutationId,
  incrementRevision,
  parseVaultStamp,
  type AuthenticatedSession,
  type MutationReceipt,
  type RemoteError,
  type RemoteSyncTransport,
  type VaultStamp,
} from "../../adapters/remoteSyncAdapter.ts";
import { err, ok, type Result } from "../../shared/result.ts";
import type { PatientStateSnapshot } from "../model/types.ts";
import { SYNC_ENVELOPE_CONTEXT } from "./encryptedSync.ts";
import { parsePatientStateSnapshot } from "./patientStore.ts";

export interface RemoteSyncScopeConfig {
  readonly app: string;
  readonly env: string;
}

export interface UnlockedVaultContext {
  readonly authSession: AuthenticatedSession;
  readonly stamp: VaultStamp;
  readonly keyring: KeyringV2;
  readonly dataKey: CryptoKey;
}

export interface ConflictRecord {
  readonly localSnapshot: PatientStateSnapshot;
  readonly remoteSnapshot: PatientStateSnapshot;
  readonly remoteStamp: VaultStamp;
}

export interface UnknownCommitRecord {
  readonly mutationId: string;
  readonly operation: "create" | "put" | "reset" | "delete";
  readonly localSnapshotPreserved: PatientStateSnapshot;
  /** create / reset 応答喪失時も 40 字リカバリキーを消失させず、突合確定までメモリ内に一時保持する。 */
  readonly pendingRecoveryKey?: string;
}

export type RemoteSyncState =
  | { readonly phase: "disabled" }
  | { readonly phase: "logged_out" }
  | { readonly phase: "authenticated_locked"; readonly authSession: AuthenticatedSession; readonly hasRemoteVault: boolean }
  | { readonly phase: "unlocked_synced"; readonly vault: UnlockedVaultContext; readonly oneTimeRecoveryKey?: string }
  | { readonly phase: "conflict_detected"; readonly vault: UnlockedVaultContext; readonly conflict: ConflictRecord }
  | { readonly phase: "unknown_commit"; readonly pending: UnknownCommitRecord; readonly requiresReauth: boolean };

export type RemoteStateMachineError = RemoteError | CryptoFailure | "corrupt_snapshot" | "revision_overflow" | "invalid_revision";

const scopeOf = (cfg: RemoteSyncScopeConfig, vaultId: string, generation: string): VaultAadScope => ({
  app: cfg.app,
  env: cfg.env,
  vaultId,
  generation,
});

/** 1. 認証状態の確認（ログインと復号は別段階）。 */
export async function checkRemoteAuthSession(
  transport: RemoteSyncTransport,
): Promise<Result<Extract<RemoteSyncState, { readonly phase: "logged_out" | "authenticated_locked" }>, RemoteStateMachineError>> {
  const sessRes = await transport.session();
  if (!sessRes.ok) {
    if (sessRes.error === "unauthenticated") {
      return ok({ phase: "logged_out" });
    }
    return sessRes;
  }
  const vaultRes = await transport.getVault();
  if (!vaultRes.ok && vaultRes.error !== "vault_not_found") {
    return vaultRes;
  }
  return ok({
    phase: "authenticated_locked",
    authSession: sessRes.value,
    hasRemoteVault: vaultRes.ok,
  });
}

/** 2. サーバー予約 vaultId を取得し、端末内 v2 暗号化で初回作成する（revision="1", If-None-Match:*）。 */
export async function initializeRemoteVault(params: {
  readonly transport: RemoteSyncTransport;
  readonly config: RemoteSyncScopeConfig;
  readonly authSession: AuthenticatedSession;
  readonly passphrase: string;
  readonly localSnapshot: PatientStateSnapshot;
}): Promise<Result<Extract<RemoteSyncState, { readonly phase: "unlocked_synced" | "unknown_commit" }>, RemoteStateMachineError>> {
  const reserved = await params.transport.reserveVaultId();
  if (!reserved.ok) {
    return reserved;
  }
  const generation = crypto.randomUUID();
  const scope = scopeOf(params.config, reserved.value.vaultId, generation);
  const created = await createKeyringV2(params.passphrase, scope);
  if (!created.ok) {
    return created;
  }
  const sealed = await encryptJsonV2(created.value.dataKey, params.localSnapshot, {
    scope,
    context: SYNC_ENVELOPE_CONTEXT,
    revision: "1",
  });
  if (!sealed.ok) {
    return sealed;
  }
  const mutationId = generateMutationId();
  const res = await params.transport.createVault({
    vaultId: reserved.value.vaultId,
    keyring: created.value.keyring,
    envelope: sealed.value,
    mutationId,
    ifNoneMatch: "*",
  });
  if (!res.ok) {
    if (res.error === "unknown_commit") {
      return ok({
        phase: "unknown_commit",
        pending: {
          mutationId,
          operation: "create",
          localSnapshotPreserved: params.localSnapshot,
          pendingRecoveryKey: created.value.recoveryKey,
        },
        requiresReauth: false,
      });
    }
    return res;
  }
  const validatedStamp = parseVaultStamp(res.value);
  if (!validatedStamp.ok || validatedStamp.value.vaultId !== reserved.value.vaultId || validatedStamp.value.revision !== "1") {
    return err("invalid_payload");
  }
  return ok({
    phase: "unlocked_synced",
    vault: {
      authSession: params.authSession,
      stamp: validatedStamp.value,
      keyring: created.value.keyring,
      dataKey: created.value.dataKey,
    },
    oneTimeRecoveryKey: created.value.recoveryKey,
  });
}

/** 3. 認証済みセッション上で、端末内の合言葉／40 字リカバリキーを使って復号する（ログインとは別操作）。 */
export async function unlockRemoteVault(params: {
  readonly transport: RemoteSyncTransport;
  readonly config: RemoteSyncScopeConfig;
  readonly authSession: AuthenticatedSession;
  readonly secret: UnlockSecret;
}): Promise<Result<{ readonly state: Extract<RemoteSyncState, { readonly phase: "unlocked_synced" }>; readonly snapshot: PatientStateSnapshot }, RemoteStateMachineError>> {
  const fetched = await params.transport.getVault();
  if (!fetched.ok) {
    return fetched;
  }
  const stampRes = parseVaultStamp({
    vaultId: fetched.value.vaultId,
    revision: fetched.value.revision,
    generation: fetched.value.generation,
    etag: fetched.value.etag,
    updatedAt: fetched.value.updatedAt,
  });
  if (!stampRes.ok) {
    return stampRes;
  }
  const scope = scopeOf(params.config, fetched.value.vaultId, fetched.value.generation);
  const keyRes = await unlockKeyringV2(fetched.value.keyring, params.secret, scope);
  if (!keyRes.ok) {
    return keyRes;
  }
  const plainRes = await decryptJsonV2(keyRes.value, fetched.value.envelope, {
    scope,
    context: SYNC_ENVELOPE_CONTEXT,
    revision: fetched.value.revision,
  });
  if (!plainRes.ok) {
    return plainRes;
  }
  const snapshot = parsePatientStateSnapshot(plainRes.value);
  if (snapshot === undefined) {
    return err("corrupt_snapshot");
  }
  return ok({
    state: {
      phase: "unlocked_synced",
      vault: {
        authSession: params.authSession,
        stamp: stampRes.value,
        keyring: fetched.value.keyring,
        dataKey: keyRes.value,
      },
    },
    snapshot,
  });
}

/**
 * 4. 楽観ロック（If-Match）付き更新。
 * 412 競合時は自動上書き（LWW）を行わず、厳密に新しい revision・同一 vaultId を検証した最新リモートを復号して
 * 両原本を並べる conflict_detected 状態へ遷移する（古い revision へのロールバック攻撃を拒否）。
 */
export async function pushRemoteVaultCas(params: {
  readonly transport: RemoteSyncTransport;
  readonly config: RemoteSyncScopeConfig;
  readonly vault: UnlockedVaultContext;
  readonly localSnapshot: PatientStateSnapshot;
}): Promise<Result<Extract<RemoteSyncState, { readonly phase: "unlocked_synced" | "conflict_detected" | "unknown_commit" }>, RemoteStateMachineError>> {
  const nextRev = incrementRevision(params.vault.stamp.revision);
  if (!nextRev.ok) {
    return nextRev;
  }
  const scope = scopeOf(params.config, params.vault.stamp.vaultId, params.vault.stamp.generation);
  const sealed = await encryptJsonV2(params.vault.dataKey, params.localSnapshot, {
    scope,
    context: SYNC_ENVELOPE_CONTEXT,
    revision: nextRev.value,
  });
  if (!sealed.ok) {
    return sealed;
  }
  const mutationId = generateMutationId();
  const res = await params.transport.putVault({
    ifMatch: params.vault.stamp.etag,
    mutationId,
    envelope: sealed.value,
  });
  if (!res.ok) {
    if (res.error === "unknown_commit") {
      return ok({
        phase: "unknown_commit",
        pending: { mutationId, operation: "put", localSnapshotPreserved: params.localSnapshot },
        requiresReauth: false,
      });
    }
    if (res.error === "conflict") {
      const latest = await params.transport.getVault();
      if (!latest.ok) {
        return latest;
      }
      const remoteStampRes = parseVaultStamp({
        vaultId: latest.value.vaultId,
        revision: latest.value.revision,
        generation: latest.value.generation,
        etag: latest.value.etag,
        updatedAt: latest.value.updatedAt,
      });
      if (!remoteStampRes.ok) {
        return remoteStampRes;
      }
      // ロールバック攻撃防止：別 vaultId や既知 revision 以下の古い版を競合相手として受け入れない
      if (remoteStampRes.value.vaultId !== params.vault.stamp.vaultId) {
        return err("scope_mismatch");
      }
      const revCmp = compareRevisions(remoteStampRes.value.revision, params.vault.stamp.revision);
      if (!revCmp.ok || revCmp.value < 0) {
        return err("revision_mismatch");
      }
      // 同一 revision で競合が返るのは復旧 epoch 更新等のケース（同一世代かつ ETag 変更のみ許可）
      if (revCmp.value === 0 && remoteStampRes.value.etag === params.vault.stamp.etag) {
        return err("revision_mismatch");
      }
      if (remoteStampRes.value.generation !== params.vault.stamp.generation) {
        return err("scope_mismatch");
      }
      const latestScope = scopeOf(params.config, latest.value.vaultId, latest.value.generation);
      const latestPlain = await decryptJsonV2(params.vault.dataKey, latest.value.envelope, {
        scope: latestScope,
        context: SYNC_ENVELOPE_CONTEXT,
        revision: latest.value.revision,
      });
      if (!latestPlain.ok) {
        return latestPlain;
      }
      const remoteSnapshot = parsePatientStateSnapshot(latestPlain.value);
      if (remoteSnapshot === undefined) {
        return err("corrupt_snapshot");
      }
      return ok({
        phase: "conflict_detected",
        vault: params.vault,
        conflict: { localSnapshot: params.localSnapshot, remoteSnapshot, remoteStamp: remoteStampRes.value },
      });
    }
    return res;
  }
  const validatedStamp = parseVaultStamp(res.value);
  if (!validatedStamp.ok || validatedStamp.value.vaultId !== params.vault.stamp.vaultId || validatedStamp.value.revision !== nextRev.value) {
    return err("invalid_payload");
  }
  return ok({
    phase: "unlocked_synced",
    vault: { ...params.vault, stamp: validatedStamp.value },
  });
}

/** 5. 手動競合解消：利用者が選んだスナップショット（ローカル優先／リモート優先／手動統合）を最新 ETag 上へ再暗号化保存する。 */
export function resolveConflictManually(params: {
  readonly transport: RemoteSyncTransport;
  readonly config: RemoteSyncScopeConfig;
  readonly vault: UnlockedVaultContext;
  readonly conflict: ConflictRecord;
  readonly chosenSnapshot: PatientStateSnapshot;
}): Promise<Result<Extract<RemoteSyncState, { readonly phase: "unlocked_synced" | "conflict_detected" | "unknown_commit" }>, RemoteStateMachineError>> {
  return pushRemoteVaultCas({
    transport: params.transport,
    config: params.config,
    vault: { ...params.vault, stamp: params.conflict.remoteStamp },
    localSnapshot: params.chosenSnapshot,
  });
}

/** 6. 原子的な鍵再初期化（認証済み＋確認済みローカル原本＋新合言葉＋新 generation＋step-up）。成功時は旧セッション失効。 */
export async function resetRemoteVaultAtomic(params: {
  readonly transport: RemoteSyncTransport;
  readonly config: RemoteSyncScopeConfig;
  readonly currentStamp: VaultStamp;
  readonly newPassphrase: string;
  readonly localSnapshot: PatientStateSnapshot;
}): Promise<
  Result<
    | { readonly outcome: "reset_reauth_required"; readonly stamp: VaultStamp; readonly recoveryKey: string }
    | { readonly outcome: "unknown_commit"; readonly pending: UnknownCommitRecord },
    RemoteStateMachineError
  >
> {
  const nextRev = incrementRevision(params.currentStamp.revision);
  if (!nextRev.ok) {
    return nextRev;
  }
  const newGeneration = crypto.randomUUID();
  const scope = scopeOf(params.config, params.currentStamp.vaultId, newGeneration);
  const created = await createKeyringV2(params.newPassphrase, scope);
  if (!created.ok) {
    return created;
  }
  const sealed = await encryptJsonV2(created.value.dataKey, params.localSnapshot, {
    scope,
    context: SYNC_ENVELOPE_CONTEXT,
    revision: nextRev.value,
  });
  if (!sealed.ok) {
    return sealed;
  }
  const mutationId = generateMutationId();
  const res = await params.transport.resetVault({
    ifMatch: params.currentStamp.etag,
    mutationId,
    keyring: created.value.keyring,
    envelope: sealed.value,
  });
  if (!res.ok) {
    if (res.error === "unknown_commit") {
      return ok({
        outcome: "unknown_commit",
        pending: {
          mutationId,
          operation: "reset",
          localSnapshotPreserved: params.localSnapshot,
          pendingRecoveryKey: created.value.recoveryKey,
        },
      });
    }
    return res;
  }
  const validatedStamp = parseVaultStamp(res.value);
  if (
    !validatedStamp.ok ||
    validatedStamp.value.vaultId !== params.currentStamp.vaultId ||
    validatedStamp.value.generation !== newGeneration ||
    validatedStamp.value.revision !== nextRev.value
  ) {
    return err("invalid_payload");
  }
  return ok({
    outcome: "reset_reauth_required",
    stamp: validatedStamp.value,
    recoveryKey: created.value.recoveryKey,
  });
}

/**
 * 7. 応答喪失（unknown_commit）の安全突合：再認証後の同一 subject で receipt を照会し、最新 GET と突合する。
 * receipt は過去の成功記録であって現在状態の保証ではないため、必ず最新状態と突き合わせる。
 */
export async function reconcileUnknownCommit(params: {
  readonly transport: RemoteSyncTransport;
  readonly mutationId: string;
}): Promise<
  Result<
    {
      readonly receipt: MutationReceipt | undefined;
      readonly latestStamp: VaultStamp | undefined;
      readonly matchesLatest: boolean;
    },
    RemoteError
  >
> {
  const receiptRes = await params.transport.getMutationReceipt(params.mutationId);
  if (!receiptRes.ok) {
    return receiptRes;
  }
  const latestRes = await params.transport.getVault();
  if (!latestRes.ok && latestRes.error !== "vault_not_found") {
    return latestRes;
  }
  const latestStamp: VaultStamp | undefined = latestRes.ok
    ? {
        vaultId: latestRes.value.vaultId,
        revision: latestRes.value.revision,
        generation: latestRes.value.generation,
        etag: latestRes.value.etag,
        updatedAt: latestRes.value.updatedAt,
      }
    : undefined;
  const receipt = receiptRes.value;
  const matchesLatest =
    receipt !== undefined &&
    ((receipt.operation === "delete" && latestStamp === undefined) ||
      (latestStamp !== undefined &&
        latestStamp.vaultId === receipt.stamp.vaultId &&
        latestStamp.generation === receipt.stamp.generation &&
        latestStamp.revision === receipt.stamp.revision));
  return ok({ receipt, latestStamp, matchesLatest });
}
