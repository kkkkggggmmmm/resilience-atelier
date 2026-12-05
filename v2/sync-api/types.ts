/**
 * 当事者専用 任意 E2E 同期 API の契約型（W01 / W02 共通）。
 * - 医療者 AI 中継（v2/gateway/）とは物理・権限を完全分離する。
 * - ログ／メトリクスには本文・Cookie・認証証明・合言葉を一切含めない。
 */
import type { EncryptedEnvelopeV2, KeyringV2 } from "../src/adapters/cryptoAdapter.ts";
import type {
  ETag,
  MutationReceipt,
  RemoteError,
  RemoteVault,
  Revision,
  VaultReservation,
  VaultStamp,
} from "../src/adapters/remoteSyncAdapter.ts";
import type { Result } from "../src/shared/result.ts";

export interface SyncSessionRecord {
  readonly sessionId: string;
  readonly tokenHash: string;
  readonly app: string;
  readonly env: string;
  readonly subject: string;
  readonly csrfToken: string;
  readonly createdAtMs: number;
  readonly lastSeenAtMs: number;
  /** Passkey / UV 付き再認証の最終時刻（破壊的操作の step-up 5 分以内に使用）。 */
  readonly stepUpAuthAtMs: number;
  readonly expiresAtMs: number;
  readonly revokedAtMs?: number;
}

/**
 * 成熟 WebAuthn（Passkey）検証契約の境界型。
 * ※ ユニットテストのモック検証器は実認証器・OS 署名の受入試験を代替しない（実機受入は NOT_RUN）。
 */
export interface PasskeyAssertionCheckInput {
  readonly expectedRpId: string;
  readonly expectedOrigin: string;
  readonly expectedChallenge: string;
  readonly requireUserVerification: true;
  readonly credentialId: string;
  readonly assertionPayload: unknown;
}

export interface PasskeyVerifier {
  readonly verifyAssertion: (
    input: PasskeyAssertionCheckInput,
  ) => Promise<Result<{ readonly subject: string; readonly signCount: number; readonly userVerified: true }, "unauthenticated" | "forbidden">>;
}

export interface StoreContext {
  readonly app: string;
  readonly env: string;
  readonly subject: string;
  readonly nowMs: number;
  readonly etagSecret: string;
}

export interface StoreWriteOutcome {
  readonly status: 200 | 201;
  readonly stamp: VaultStamp;
  readonly replayed: boolean;
  readonly sessionsRevoked: boolean;
}

export interface SyncStore {
  readonly getRecoveryEpoch: (app: string, env: string) => Promise<string>;
  readonly bumpRecoveryEpoch: (app: string, env: string, nextEpoch: string) => Promise<void>;
  readonly getSessionByTokenHash: (tokenHash: string, app: string, env: string, nowMs: number) => Promise<SyncSessionRecord | undefined>;
  readonly touchSession?: (tokenHash: string, app: string, env: string, nowMs: number) => Promise<void>;
  readonly revokeAllSessionsForSubject: (app: string, env: string, subject: string, nowMs: number) => Promise<number>;
  readonly reserveVaultId: (ctx: StoreContext, ttlMs: number) => Promise<Result<VaultReservation, RemoteError>>;
  readonly getActiveVault: (ctx: StoreContext) => Promise<Result<RemoteVault | undefined, RemoteError>>;
  readonly getActiveReservation: (ctx: StoreContext) => Promise<VaultReservation | undefined>;
  readonly getMutationReceipt: (ctx: StoreContext, mutationId: string) => Promise<Result<MutationReceipt | undefined, RemoteError>>;
  readonly createVaultAtomic: (
    ctx: StoreContext,
    input: {
      readonly vaultId: string;
      readonly keyring: KeyringV2;
      readonly envelope: EncryptedEnvelopeV2;
      readonly mutationId: string;
      readonly payloadDigest: string;
      readonly receiptTtlMs: number;
    },
  ) => Promise<Result<StoreWriteOutcome, RemoteError>>;
  readonly putVaultAtomic: (
    ctx: StoreContext,
    input: {
      readonly ifMatch: ETag;
      readonly envelope: EncryptedEnvelopeV2;
      readonly mutationId: string;
      readonly payloadDigest: string;
      readonly receiptTtlMs: number;
    },
  ) => Promise<Result<StoreWriteOutcome, RemoteError>>;
  readonly resetVaultAtomic: (
    ctx: StoreContext,
    input: {
      readonly ifMatch: ETag;
      readonly keyring: KeyringV2;
      readonly envelope: EncryptedEnvelopeV2;
      readonly mutationId: string;
      readonly payloadDigest: string;
      readonly receiptTtlMs: number;
    },
  ) => Promise<Result<StoreWriteOutcome, RemoteError>>;
  readonly deleteVaultAtomic: (
    ctx: StoreContext,
    input: {
      readonly ifMatch: ETag;
      readonly mutationId: string;
      readonly payloadDigest: string;
      readonly receiptTtlMs: number;
    },
  ) => Promise<Result<StoreWriteOutcome, RemoteError>>;
}

export interface SyncRateLimiter {
  readonly allow: (clientKey: string, nowMs: number) => boolean;
}

/** 匿名メトリクスのみ。Cookie・リクエスト本文・認証証明・合言葉・subject を絶対に含めない。 */
export interface SyncMetricEvent {
  readonly requestId: string;
  readonly route: string;
  readonly status: number;
  readonly errorCode?: string;
  readonly durationMs: number;
}

export interface SyncApiConfig {
  readonly app: string;
  readonly env: string;
  readonly allowedOrigin: string;
  readonly etagSecret: string;
  readonly store: SyncStore;
  readonly rateLimiter: SyncRateLimiter;
  readonly now?: () => number;
  readonly idleTimeoutMs?: number;
  readonly stepUpWindowMs?: number;
  readonly reservationTtlMs?: number;
  readonly receiptTtlMs?: number;
  readonly onMetric?: (event: SyncMetricEvent) => void;
}

export type RevisionString = Revision;
