/**
 * W01 ユニットテスト用のインメモリ SyncStore フィクスチャ。
 * - 実 Postgres 検証（W02）の代替ではない（Postgres の RLS・並列トランザクション検証は W02 で実 DB に対して行う）。
 * - 予約有効期限・部分一意現役制約・永続 tombstone・CAS・冪等性 receipt・reset/delete 同時セッション失効・
 *   復旧 epoch 更新・ロールバック試験用の障害注入（failNextWrite）を備える。
 */
import { randomUUID } from "node:crypto";
import type { EncryptedEnvelopeV2, KeyringV2 } from "../src/adapters/cryptoAdapter.ts";
import {
  incrementRevision,
  type RemoteError,
  type Revision,
  type VaultStamp,
} from "../src/adapters/remoteSyncAdapter.ts";
import { err, ok, type Result } from "../src/shared/result.ts";
import { buildStrongETag, equalSecretText, hashSessionToken } from "./canonical.ts";
import type { StoreContext, StoreWriteOutcome, SyncSessionRecord, SyncStore } from "./types.ts";

interface StoredVaultRow {
  readonly app: string;
  readonly env: string;
  readonly subject: string;
  readonly vaultId: string;
  keyring: KeyringV2;
  envelope: EncryptedEnvelopeV2 | null;
  revision: Revision;
  generation: string;
  readonly usedGenerations: Set<string>;
  updatedAt: string;
  deletedAt?: string;
}

interface StoredReservationRow {
  readonly app: string;
  readonly env: string;
  readonly subject: string;
  readonly vaultId: string;
  readonly expiresAtMs: number;
}

interface StoredReceiptRow {
  readonly app: string;
  readonly env: string;
  readonly subject: string;
  readonly mutationId: string;
  readonly operation: "create" | "put" | "reset" | "delete";
  readonly payloadDigest: string;
  readonly status: 200 | 201;
  readonly stamp: VaultStamp;
  readonly recordedAt: string;
  readonly expiresAtMs: number;
}

export interface MemorySyncStoreFixture extends SyncStore {
  readonly seedSession: (params: {
    readonly token: string;
    readonly csrfToken: string;
    readonly app: string;
    readonly env: string;
    readonly subject: string;
    readonly nowMs: number;
    readonly stepUpAuthAtMs?: number;
    readonly expiresAtMs?: number;
  }) => SyncSessionRecord;
  readonly injectNextWriteFailure: () => void;
  readonly snapshotRawRows: () => {
    readonly vaults: readonly { readonly vaultId: string; readonly deletedAt?: string; readonly revision: Revision; readonly generation: string }[];
    readonly activeSessionCount: number;
  };
}

export function createMemorySyncStoreFixture(initialEpoch = "epoch-1"): MemorySyncStoreFixture {
  const epochs = new Map<string, string>();
  const sessions = new Map<string, SyncSessionRecord>();
  const vaultsById = new Map<string, StoredVaultRow>();
  const reservations = new Map<string, StoredReservationRow>();
  const receipts = new Map<string, StoredReceiptRow>();
  let failNext = false;

  const envKey = (app: string, env: string): string => `${app}::${env}`;
  const subKey = (app: string, env: string, subject: string): string => `${app}::${env}::${subject}`;
  const receiptKey = (app: string, env: string, subject: string, mutationId: string): string =>
    `${app}::${env}::${subject}::${mutationId}`;

  const getEpochSync = (app: string, env: string): string => epochs.get(envKey(app, env)) ?? initialEpoch;

  const makeStamp = (ctx: StoreContext, row: StoredVaultRow): VaultStamp => {
    const recoveryEpoch = getEpochSync(ctx.app, ctx.env);
    const etag = buildStrongETag(ctx.etagSecret, {
      recoveryEpoch,
      app: row.app,
      env: row.env,
      vaultId: row.vaultId,
      generation: row.generation,
      revision: row.revision,
    });
    return {
      vaultId: row.vaultId,
      revision: row.revision,
      generation: row.generation,
      etag,
      updatedAt: row.updatedAt,
      ...(row.deletedAt === undefined ? {} : { deletedAt: row.deletedAt }),
    };
  };

  const findActiveVault = (app: string, env: string, subject: string): StoredVaultRow | undefined => {
    for (const row of vaultsById.values()) {
      if (row.app === app && row.env === env && row.subject === subject && row.deletedAt === undefined) {
        return row;
      }
    }
    return undefined;
  };

  const revokeSubjectSessionsSync = (app: string, env: string, subject: string, nowMs: number): number => {
    let count = 0;
    for (const [key, sess] of sessions.entries()) {
      if (sess.app === app && sess.env === env && sess.subject === subject && sess.revokedAtMs === undefined) {
        sessions.set(key, { ...sess, revokedAtMs: nowMs });
        count += 1;
      }
    }
    return count;
  };

  const checkExistingReceipt = (
    ctx: StoreContext,
    mutationId: string,
    payloadDigest: string,
  ): Result<StoreWriteOutcome | undefined, RemoteError> => {
    const rec = receipts.get(receiptKey(ctx.app, ctx.env, ctx.subject, mutationId));
    if (rec === undefined) {
      return ok(undefined);
    }
    if (ctx.nowMs > rec.expiresAtMs) {
      return err("conflict");
    }
    if (!equalSecretText(rec.payloadDigest, payloadDigest)) {
      return err("idempotency_mismatch");
    }
    return ok({
      status: rec.status,
      stamp: rec.stamp,
      replayed: true,
      sessionsRevoked: rec.operation === "reset" || rec.operation === "delete",
    });
  };

  const saveReceipt = (
    ctx: StoreContext,
    mutationId: string,
    operation: "create" | "put" | "reset" | "delete",
    payloadDigest: string,
    status: 200 | 201,
    stamp: VaultStamp,
    receiptTtlMs: number,
  ): void => {
    receipts.set(receiptKey(ctx.app, ctx.env, ctx.subject, mutationId), {
      app: ctx.app,
      env: ctx.env,
      subject: ctx.subject,
      mutationId,
      operation,
      payloadDigest,
      status,
      stamp,
      recordedAt: new Date(ctx.nowMs).toISOString(),
      expiresAtMs: ctx.nowMs + receiptTtlMs,
    });
  };

  return {
    seedSession: (params) => {
      const tokenHash = hashSessionToken(params.token);
      const record: SyncSessionRecord = {
        sessionId: randomUUID(),
        tokenHash,
        app: params.app,
        env: params.env,
        subject: params.subject,
        csrfToken: params.csrfToken,
        createdAtMs: params.nowMs,
        lastSeenAtMs: params.nowMs,
        stepUpAuthAtMs: params.stepUpAuthAtMs ?? params.nowMs,
        expiresAtMs: params.expiresAtMs ?? params.nowMs + 24 * 60 * 60 * 1000,
      };
      sessions.set(tokenHash, record);
      return record;
    },
    injectNextWriteFailure: () => {
      failNext = true;
    },
    snapshotRawRows: () => ({
      vaults: [...vaultsById.values()].map((row) => ({
        vaultId: row.vaultId,
        ...(row.deletedAt === undefined ? {} : { deletedAt: row.deletedAt }),
        revision: row.revision,
        generation: row.generation,
      })),
      activeSessionCount: [...sessions.values()].filter((s) => s.revokedAtMs === undefined).length,
    }),

    getRecoveryEpoch: (app, env) => Promise.resolve(getEpochSync(app, env)),
    bumpRecoveryEpoch: (app, env, nextEpoch) => {
      epochs.set(envKey(app, env), nextEpoch);
      return Promise.resolve();
    },

    getSessionByTokenHash: (tokenHash, app, env, nowMs) => {
      const sess = sessions.get(tokenHash);
      if (sess === undefined || sess.app !== app || sess.env !== env || sess.revokedAtMs !== undefined || nowMs >= sess.expiresAtMs) {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(sess);
    },

    touchSession: (tokenHash, app, env, nowMs) => {
      const sess = sessions.get(tokenHash);
      if (sess !== undefined && sess.app === app && sess.env === env && sess.revokedAtMs === undefined && nowMs < sess.expiresAtMs) {
        sessions.set(tokenHash, { ...sess, lastSeenAtMs: nowMs });
      }
      return Promise.resolve();
    },

    revokeAllSessionsForSubject: (app, env, subject, nowMs) =>
      Promise.resolve(revokeSubjectSessionsSync(app, env, subject, nowMs)),

    reserveVaultId: (ctx, ttlMs) => {
      const key = subKey(ctx.app, ctx.env, ctx.subject);
      const existing = reservations.get(key);
      if (existing !== undefined && existing.expiresAtMs > ctx.nowMs && !vaultsById.has(existing.vaultId)) {
        return Promise.resolve(ok({ vaultId: existing.vaultId, expiresAt: new Date(existing.expiresAtMs).toISOString() }));
      }
      const next: StoredReservationRow = {
        app: ctx.app,
        env: ctx.env,
        subject: ctx.subject,
        vaultId: randomUUID().toLowerCase(),
        expiresAtMs: ctx.nowMs + ttlMs,
      };
      reservations.set(key, next);
      return Promise.resolve(ok({ vaultId: next.vaultId, expiresAt: new Date(next.expiresAtMs).toISOString() }));
    },

    getActiveReservation: (ctx) => {
      const existing = reservations.get(subKey(ctx.app, ctx.env, ctx.subject));
      if (existing === undefined || existing.expiresAtMs <= ctx.nowMs || vaultsById.has(existing.vaultId)) {
        return Promise.resolve(undefined);
      }
      return Promise.resolve({ vaultId: existing.vaultId, expiresAt: new Date(existing.expiresAtMs).toISOString() });
    },

    getActiveVault: (ctx) => {
      const row = findActiveVault(ctx.app, ctx.env, ctx.subject);
      if (row === undefined || row.envelope === null) {
        return Promise.resolve(ok(undefined));
      }
      const stamp = makeStamp(ctx, row);
      return Promise.resolve(
        ok({
          ...stamp,
          keyring: row.keyring,
          envelope: row.envelope,
        }),
      );
    },

    getMutationReceipt: (ctx, mutationId) => {
      const rec = receipts.get(receiptKey(ctx.app, ctx.env, ctx.subject, mutationId));
      if (rec === undefined || ctx.nowMs > rec.expiresAtMs) {
        return Promise.resolve(ok(undefined));
      }
      return Promise.resolve(
        ok({
          mutationId: rec.mutationId,
          operation: rec.operation,
          status: rec.status,
          stamp: rec.stamp,
          recordedAt: rec.recordedAt,
          expiresAt: new Date(rec.expiresAtMs).toISOString(),
        }),
      );
    },

    createVaultAtomic: (ctx, input) => {
      const replay = checkExistingReceipt(ctx, input.mutationId, input.payloadDigest);
      if (!replay.ok || replay.value !== undefined) {
        return Promise.resolve(replay as Result<StoreWriteOutcome, RemoteError>);
      }
      if (failNext) {
        failNext = false;
        return Promise.resolve(err("storage_error"));
      }
      // 予約済み vaultId 検証（同一 app/env/subject・期限内）
      const reservation = reservations.get(subKey(ctx.app, ctx.env, ctx.subject));
      if (reservation === undefined || reservation.vaultId !== input.vaultId || reservation.expiresAtMs <= ctx.nowMs) {
        return Promise.resolve(err("forbidden"));
      }
      // 削除済み vaultId の再利用禁止（永続 tombstone）＋現役ボールト重複禁止
      if (vaultsById.has(input.vaultId) || findActiveVault(ctx.app, ctx.env, ctx.subject) !== undefined) {
        return Promise.resolve(err("conflict"));
      }
      if (input.envelope.revision !== "1" || input.keyring.generation !== input.envelope.generation) {
        return Promise.resolve(err("invalid_payload"));
      }
      const row: StoredVaultRow = {
        app: ctx.app,
        env: ctx.env,
        subject: ctx.subject,
        vaultId: input.vaultId,
        keyring: input.keyring,
        envelope: input.envelope,
        revision: "1",
        generation: input.keyring.generation,
        usedGenerations: new Set([input.keyring.generation]),
        updatedAt: new Date(ctx.nowMs).toISOString(),
      };
      vaultsById.set(row.vaultId, row);
      reservations.delete(subKey(ctx.app, ctx.env, ctx.subject));
      const stamp = makeStamp(ctx, row);
      saveReceipt(ctx, input.mutationId, "create", input.payloadDigest, 201, stamp, input.receiptTtlMs);
      return Promise.resolve(ok({ status: 201, stamp, replayed: false, sessionsRevoked: false }));
    },

    putVaultAtomic: (ctx, input) => {
      const replay = checkExistingReceipt(ctx, input.mutationId, input.payloadDigest);
      if (!replay.ok || replay.value !== undefined) {
        return Promise.resolve(replay as Result<StoreWriteOutcome, RemoteError>);
      }
      const row = findActiveVault(ctx.app, ctx.env, ctx.subject);
      if (row === undefined) {
        return Promise.resolve(err("vault_not_found"));
      }
      const currentStamp = makeStamp(ctx, row);
      if (!equalSecretText(currentStamp.etag, input.ifMatch)) {
        return Promise.resolve(err("conflict"));
      }
      if (input.envelope.vaultId !== row.vaultId || input.envelope.generation !== row.generation) {
        return Promise.resolve(err("conflict"));
      }
      const nextRev = incrementRevision(row.revision);
      if (!nextRev.ok) {
        return Promise.resolve(err("conflict"));
      }
      if (input.envelope.revision !== nextRev.value) {
        return Promise.resolve(err("invalid_payload"));
      }
      if (failNext) {
        failNext = false;
        return Promise.resolve(err("storage_error"));
      }
      row.envelope = input.envelope;
      row.revision = nextRev.value;
      row.updatedAt = new Date(ctx.nowMs).toISOString();
      const stamp = makeStamp(ctx, row);
      saveReceipt(ctx, input.mutationId, "put", input.payloadDigest, 200, stamp, input.receiptTtlMs);
      return Promise.resolve(ok({ status: 200, stamp, replayed: false, sessionsRevoked: false }));
    },

    resetVaultAtomic: (ctx, input) => {
      const replay = checkExistingReceipt(ctx, input.mutationId, input.payloadDigest);
      if (!replay.ok || replay.value !== undefined) {
        return Promise.resolve(replay as Result<StoreWriteOutcome, RemoteError>);
      }
      const row = findActiveVault(ctx.app, ctx.env, ctx.subject);
      if (row === undefined) {
        return Promise.resolve(err("vault_not_found"));
      }
      const currentStamp = makeStamp(ctx, row);
      if (!equalSecretText(currentStamp.etag, input.ifMatch)) {
        return Promise.resolve(err("conflict"));
      }
      if (
        input.keyring.vaultId !== row.vaultId ||
        input.envelope.vaultId !== row.vaultId ||
        input.keyring.generation !== input.envelope.generation ||
        row.usedGenerations.has(input.keyring.generation)
      ) {
        return Promise.resolve(err("conflict"));
      }
      const nextRev = incrementRevision(row.revision);
      if (!nextRev.ok) {
        return Promise.resolve(err("conflict"));
      }
      if (input.envelope.revision !== nextRev.value) {
        return Promise.resolve(err("invalid_payload"));
      }
      if (failNext) {
        failNext = false;
        return Promise.resolve(err("storage_error"));
      }
      // 単一トランザクション相当：鍵束・暗号文・世代置換＋receipt＋旧セッション全失効（現セッション含む）
      row.keyring = input.keyring;
      row.envelope = input.envelope;
      row.generation = input.keyring.generation;
      row.usedGenerations.add(input.keyring.generation);
      row.revision = nextRev.value;
      row.updatedAt = new Date(ctx.nowMs).toISOString();
      const stamp = makeStamp(ctx, row);
      saveReceipt(ctx, input.mutationId, "reset", input.payloadDigest, 200, stamp, input.receiptTtlMs);
      revokeSubjectSessionsSync(ctx.app, ctx.env, ctx.subject, ctx.nowMs);
      return Promise.resolve(ok({ status: 200, stamp, replayed: false, sessionsRevoked: true }));
    },

    deleteVaultAtomic: (ctx, input) => {
      const replay = checkExistingReceipt(ctx, input.mutationId, input.payloadDigest);
      if (!replay.ok || replay.value !== undefined) {
        return Promise.resolve(replay as Result<StoreWriteOutcome, RemoteError>);
      }
      const row = findActiveVault(ctx.app, ctx.env, ctx.subject);
      if (row === undefined) {
        return Promise.resolve(err("vault_not_found"));
      }
      const currentStamp = makeStamp(ctx, row);
      if (!equalSecretText(currentStamp.etag, input.ifMatch)) {
        return Promise.resolve(err("conflict"));
      }
      const nextRev = incrementRevision(row.revision);
      if (!nextRev.ok) {
        return Promise.resolve(err("conflict"));
      }
      if (failNext) {
        failNext = false;
        return Promise.resolve(err("storage_error"));
      }
      // 永続 tombstone（暗号文 NULL・deletedAt 設定）＋receipt＋旧セッション全失効（現セッション含む）
      row.envelope = null;
      row.revision = nextRev.value;
      row.updatedAt = new Date(ctx.nowMs).toISOString();
      row.deletedAt = row.updatedAt;
      const stamp = makeStamp(ctx, row);
      saveReceipt(ctx, input.mutationId, "delete", input.payloadDigest, 200, stamp, input.receiptTtlMs);
      revokeSubjectSessionsSync(ctx.app, ctx.env, ctx.subject, ctx.nowMs);
      return Promise.resolve(ok({ status: 200, stamp, replayed: false, sessionsRevoked: true }));
    },
  };
}
