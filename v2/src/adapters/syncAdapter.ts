/**
 * 任意アカウントのゼロ知識 E2E 暗号化同期アダプタ（spec/SPEC-architecture-and-roadmap.md 第 3 節）。
 * - やり取りするのは暗号化済み鍵束（Keyring）と暗号文（EncryptedEnvelope）のみ。平文は一切渡せない型契約とする。
 * - 本番クラウド（Supabase 等）の接続・課金・デプロイは Ask first のため、既定実装は安全に未接続（not_configured）を返す。
 * - テスト・ローカル検証用のインメモリ実装と IndexedDB ボールト実装を同梱し、将来 Supabase 実装へ差し替え可能にする。
 */
import type { EncryptedEnvelope, Keyring } from "./cryptoAdapter.ts";
import type { StorageAdapter } from "./storageAdapter.ts";
import { err, ok, type Result } from "../shared/result.ts";

export interface EncryptedVaultRecord {
  readonly nickname: string;
  readonly keyring: Keyring;
  readonly envelope: EncryptedEnvelope;
  readonly updatedAt: number;
}

export type SyncTransportError = "not_configured" | "invalid_nickname" | "network_error" | "storage_error";

export interface SyncTransport {
  /** ローカル専用契約。クラウド同期は remoteSyncAdapter.ts の RemoteSyncTransport へ分離する。 */
  readonly mode: "unconfigured" | "local_preview";
  readonly getVault: (nickname: string) => Promise<Result<EncryptedVaultRecord | undefined, SyncTransportError>>;
  readonly putVault: (record: EncryptedVaultRecord) => Promise<Result<undefined, SyncTransportError>>;
  readonly deleteVault: (nickname: string) => Promise<Result<undefined, SyncTransportError>>;
  /**
   * この端末の中にある暗号化ボールトを、ニックネームによらずすべて消す（「端末の記録をすべて消す」用）。
   * 消した件数を返す。端末の中に置かない接続（未設定）は 0 件。
   */
  readonly clearLocalVaults: () => Promise<Result<number, SyncTransportError>>;
}

const NICKNAME_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/u;

export const isValidSyncNickname = (nickname: string): boolean => NICKNAME_PATTERN.test(nickname);

/** 本番クラウド未接続の既定アダプタ（無断で外部送信・課金を行わない）。 */
export function createUnconfiguredSyncTransport(): SyncTransport {
  return {
    mode: "unconfigured",
    getVault: () => Promise.resolve(err("not_configured")),
    putVault: () => Promise.resolve(err("not_configured")),
    deleteVault: () => Promise.resolve(err("not_configured")),
    clearLocalVaults: () => Promise.resolve(ok(0)),
  };
}

/** テスト用のメモリ内暗号化ボールト。平文は一切受け取らない。 */
export function createMemorySyncTransport(): SyncTransport {
  const vaults = new Map<string, EncryptedVaultRecord>();
  return {
    mode: "local_preview",
    getVault: (nickname) => {
      if (!isValidSyncNickname(nickname)) {
        return Promise.resolve(err("invalid_nickname"));
      }
      return Promise.resolve(ok(vaults.get(nickname)));
    },
    putVault: (record) => {
      if (!isValidSyncNickname(record.nickname)) {
        return Promise.resolve(err("invalid_nickname"));
      }
      vaults.set(record.nickname, record);
      return Promise.resolve(ok(undefined));
    },
    deleteVault: (nickname) => {
      if (!isValidSyncNickname(nickname)) {
        return Promise.resolve(err("invalid_nickname"));
      }
      vaults.delete(nickname);
      return Promise.resolve(ok(undefined));
    },
    clearLocalVaults: () => {
      const removed = vaults.size;
      vaults.clear();
      return Promise.resolve(ok(removed));
    },
  };
}

/**
 * クラウド未接続の開発版で、端末内ボールトに対して本物の Web Crypto E2E 暗号化同期プロトコルを試すためのアダプタ。
 * 保存されるのは Keyring と EncryptedEnvelope だけであり、別端末のクラウド同期を模した検証に使える。
 */
export function createLocalVaultSyncTransport(storage: StorageAdapter): SyncTransport {
  const keyOf = (nickname: string): string => `vault:${nickname}`;
  return {
    mode: "local_preview",
    getVault: async (nickname) => {
      if (!isValidSyncNickname(nickname)) {
        return err("invalid_nickname");
      }
      const res = await storage.get(keyOf(nickname));
      if (!res.ok) {
        return err("storage_error");
      }
      return ok(res.value as EncryptedVaultRecord | undefined);
    },
    putVault: async (record) => {
      if (!isValidSyncNickname(record.nickname)) {
        return err("invalid_nickname");
      }
      const res = await storage.set(keyOf(record.nickname), record);
      return res.ok ? ok(undefined) : err("storage_error");
    },
    deleteVault: async (nickname) => {
      if (!isValidSyncNickname(nickname)) {
        return err("invalid_nickname");
      }
      const res = await storage.remove(keyOf(nickname));
      return res.ok ? ok(undefined) : err("storage_error");
    },
    clearLocalVaults: async () => {
      const listed = await storage.keys();
      if (!listed.ok) {
        return err("storage_error");
      }
      const vaultKeys = listed.value.filter((key) => key.startsWith("vault:"));
      for (const key of vaultKeys) {
        const res = await storage.remove(key);
        if (!res.ok) {
          return err("storage_error");
        }
      }
      return ok(vaultKeys.length);
    },
  };
}
