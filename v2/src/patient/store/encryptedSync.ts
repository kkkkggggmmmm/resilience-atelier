/**
 * 任意アカウントのゼロ知識 E2E 暗号化同期エンジン（spec/SPEC-architecture-and-roadmap.md 第 3 節）。
 * - Phase 1 の cryptoAdapter.ts（PBKDF2-SHA256 60 万回 + AES-GCM-256 + 40 字リカバリキー）と syncAdapter.ts を組み合わせる。
 * - 端末外へ出るのは暗号化済み鍵束（Keyring）と暗号文（EncryptedEnvelope）だけで、平文や合言葉・リカバリキーは一切送信しない。
 * - 鍵を紛失した場合は、クラウド側ボールトを破棄して端末ローカルの元データから新しい鍵束で再初期化できる。
 */
import {
  createKeyring,
  decryptJson,
  encryptJson,
  unlockKeyring,
  type CryptoFailure,
  type Keyring,
  type UnlockSecret,
} from "../../adapters/cryptoAdapter.ts";
import { isValidSyncNickname, type SyncTransport, type SyncTransportError } from "../../adapters/syncAdapter.ts";
import { err, ok, type Result } from "../../shared/result.ts";
import type { PatientStateSnapshot } from "../model/types.ts";
import { parsePatientStateSnapshot } from "./patientStore.ts";

export const SYNC_ENVELOPE_CONTEXT = "patient/studio-snapshot";

export type EncryptedSyncError = CryptoFailure | SyncTransportError | "vault_not_found" | "corrupt_snapshot";

export interface SyncSession {
  readonly nickname: string;
  readonly keyring: Keyring;
  readonly dataKey: CryptoKey;
  readonly lastSyncedAt: number;
}

export interface SetupSyncSuccess extends SyncSession {
  /** 一度だけ画面に表示して紙やパスワード管理アプリに控えてもらう。どこにも保存しない。 */
  readonly recoveryKey: string;
}

export async function setupEncryptedSync(params: {
  readonly nickname: string;
  readonly passphrase: string;
  readonly snapshot: PatientStateSnapshot;
  readonly transport: SyncTransport;
  readonly nowMs?: number;
}): Promise<Result<SetupSyncSuccess, EncryptedSyncError>> {
  const nickname = params.nickname.trim();
  if (!isValidSyncNickname(nickname)) {
    return err("invalid_nickname");
  }
  const created = await createKeyring(params.passphrase);
  if (!created.ok) {
    return created;
  }
  const sealed = await encryptJson(created.value.dataKey, params.snapshot, SYNC_ENVELOPE_CONTEXT);
  if (!sealed.ok) {
    return sealed;
  }
  const nowMs = params.nowMs ?? Date.now();
  const put = await params.transport.putVault({
    nickname,
    keyring: created.value.keyring,
    envelope: sealed.value,
    updatedAt: nowMs,
  });
  if (!put.ok) {
    return put;
  }
  return ok({
    nickname,
    keyring: created.value.keyring,
    dataKey: created.value.dataKey,
    recoveryKey: created.value.recoveryKey,
    lastSyncedAt: nowMs,
  });
}

export async function pushEncryptedSnapshot(params: {
  readonly nickname: string;
  readonly dataKey: CryptoKey;
  readonly keyring: Keyring;
  readonly snapshot: PatientStateSnapshot;
  readonly transport: SyncTransport;
  readonly nowMs?: number;
}): Promise<Result<{ readonly syncedAt: number }, EncryptedSyncError>> {
  const sealed = await encryptJson(params.dataKey, params.snapshot, SYNC_ENVELOPE_CONTEXT);
  if (!sealed.ok) {
    return sealed;
  }
  const nowMs = params.nowMs ?? Date.now();
  const put = await params.transport.putVault({
    nickname: params.nickname,
    keyring: params.keyring,
    envelope: sealed.value,
    updatedAt: nowMs,
  });
  if (!put.ok) {
    return put;
  }
  return ok({ syncedAt: nowMs });
}

export async function pullAndDecryptSnapshot(params: {
  readonly nickname: string;
  readonly secret: UnlockSecret;
  readonly transport: SyncTransport;
}): Promise<Result<{ readonly session: SyncSession; readonly snapshot: PatientStateSnapshot }, EncryptedSyncError>> {
  const nickname = params.nickname.trim();
  if (!isValidSyncNickname(nickname)) {
    return err("invalid_nickname");
  }
  const fetched = await params.transport.getVault(nickname);
  if (!fetched.ok) {
    return fetched;
  }
  if (fetched.value === undefined) {
    return err("vault_not_found");
  }
  const unlocked = await unlockKeyring(fetched.value.keyring, params.secret);
  if (!unlocked.ok) {
    return unlocked;
  }
  const opened = await decryptJson(unlocked.value, fetched.value.envelope, SYNC_ENVELOPE_CONTEXT);
  if (!opened.ok) {
    return opened;
  }
  const snapshot = parsePatientStateSnapshot(opened.value);
  if (snapshot === undefined) {
    return err("corrupt_snapshot");
  }
  return ok({
    session: {
      nickname,
      keyring: fetched.value.keyring,
      dataKey: unlocked.value,
      lastSyncedAt: fetched.value.updatedAt,
    },
    snapshot,
  });
}

/** 鍵紛失時：クラウド側ボールトを破棄し、端末ローカルの元データから新しい合言葉・鍵束で再初期化する。 */
export async function resetCloudVaultAndReinit(params: {
  readonly nickname: string;
  readonly newPassphrase: string;
  readonly localSnapshot: PatientStateSnapshot;
  readonly transport: SyncTransport;
  readonly nowMs?: number;
}): Promise<Result<SetupSyncSuccess, EncryptedSyncError>> {
  const nickname = params.nickname.trim();
  if (!isValidSyncNickname(nickname)) {
    return err("invalid_nickname");
  }
  const deleted = await params.transport.deleteVault(nickname);
  if (!deleted.ok) {
    return deleted;
  }
  return setupEncryptedSync({
    nickname,
    passphrase: params.newPassphrase,
    snapshot: params.localSnapshot,
    transport: params.transport,
    ...(params.nowMs === undefined ? {} : { nowMs: params.nowMs }),
  });
}

export function deleteCloudVault(nickname: string, transport: SyncTransport): Promise<Result<undefined, SyncTransportError>> {
  return transport.deleteVault(nickname.trim());
}
