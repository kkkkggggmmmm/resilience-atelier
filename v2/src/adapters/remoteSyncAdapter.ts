/**
 * クラウド同期専用の厳格契約・実行時スキーマ検証（W01 / S01 仕様候補）。
 * - ローカル専用の SyncTransport（syncAdapter.ts）とは完全に分離する。
 * - Revision（Postgres BIGINT）は必ず正の 10 進整数文字列として扱い、JS Number へ変換しない。
 * - クライアントは subject / accountId / nickname を認可根拠として渡さず、すべてサーバー確認済みセッションへ委ねる。
 * - 既定実装は未接続（not_configured）であり、実 HTTP 通信・認証情報・クラウド接続を一切含まない。
 */
import type { EncryptedEnvelopeV2, KeyringV2 } from "./cryptoAdapter.ts";
import type { SyncTransportError } from "./syncAdapter.ts";
import { isRecord } from "../shared/guards.ts";
import { err, ok, type Result } from "../shared/result.ts";

/** 正の 10 進整数文字列（DB BIGINT。JS Number へ変換禁止）。 */
export type Revision = string;

/** 不透明な強 ETag（W/ 弱 ETag 禁止。環境・復旧 epoch・vault・世代・revision に束縛）。 */
export type ETag = string;

export type RemoteError =
  | SyncTransportError
  | "unauthenticated"
  | "forbidden"
  | "reauth_required"
  | "vault_not_found"
  | "conflict"
  | "precondition_required"
  | "invalid_payload"
  | "payload_too_large"
  | "rate_limited"
  | "unsupported_version"
  | "idempotency_mismatch"
  | "maintenance"
  | "unknown_commit";

export interface AuthenticatedSession {
  /** サーバー確認済みのアプリ固有 ID（認証資格情報ではない）。 */
  readonly subject: string;
  readonly expiresAt: string;
  readonly reservedVaultId?: string;
}

export interface VaultReservation {
  readonly vaultId: string;
  readonly expiresAt: string;
}

export interface VaultStamp {
  readonly vaultId: string;
  readonly revision: Revision;
  readonly generation: string;
  readonly etag: ETag;
  readonly updatedAt: string;
  readonly deletedAt?: string;
}

export interface RemoteVault extends VaultStamp {
  readonly keyring: KeyringV2;
  readonly envelope: EncryptedEnvelopeV2;
}

export interface Mutation {
  readonly mutationId: string;
  readonly ifMatch: ETag;
}

export interface MutationReceipt {
  readonly mutationId: string;
  readonly operation: "create" | "put" | "reset" | "delete";
  readonly status: number;
  readonly stamp: VaultStamp;
  readonly recordedAt: string;
  readonly expiresAt: string;
}

export interface RemoteSyncTransport {
  readonly mode: "remote";
  readonly session: () => Promise<Result<AuthenticatedSession, RemoteError>>;
  readonly reserveVaultId: () => Promise<Result<VaultReservation, RemoteError>>;
  readonly getVault: () => Promise<Result<RemoteVault, RemoteError>>;
  readonly createVault: (input: {
    readonly vaultId: string;
    readonly keyring: KeyringV2;
    readonly envelope: EncryptedEnvelopeV2;
    readonly mutationId: string;
    readonly ifNoneMatch: "*";
  }) => Promise<Result<VaultStamp, RemoteError>>;
  readonly putVault: (
    input: Mutation & { readonly envelope: EncryptedEnvelopeV2 },
  ) => Promise<Result<VaultStamp, RemoteError>>;
  readonly resetVault: (
    input: Mutation & { readonly keyring: KeyringV2; readonly envelope: EncryptedEnvelopeV2 },
  ) => Promise<Result<VaultStamp, RemoteError>>;
  readonly deleteVault: (input: Mutation) => Promise<Result<VaultStamp, RemoteError>>;
  readonly getMutationReceipt: (mutationId: string) => Promise<Result<MutationReceipt | undefined, RemoteError>>;
}

// ------------------------------------------------------------------ limits & strict validators
export const MAX_PG_BIGINT = 9_223_372_036_854_775_807n;
export const MAX_KEYRING_BYTES = 16_384;
export const MAX_ENVELOPE_BYTES = 524_288;
export const MAX_HTTP_BODY_BYTES = 589_824;
export const MAX_JSON_DEPTH = 12;

const POSITIVE_DECIMAL_PATTERN = /^[1-9][0-9]{0,18}$/u;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const STRONG_ETAG_PATTERN = /^"[A-Za-z0-9._:/+-]{8,256}"$/u;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;
const IDENTIFIER_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/u;
const MUTATION_ID_PATTERN = /^[A-Za-z0-9_-]{22,128}$/u;
const CONTEXT_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/u;

const utf8ByteLength = (text: string): number => new TextEncoder().encode(text).byteLength;

export function isValidRevision(value: unknown): value is Revision {
  if (typeof value !== "string" || !POSITIVE_DECIMAL_PATTERN.test(value)) {
    return false;
  }
  const parsed = BigInt(value);
  return parsed >= 1n && parsed <= MAX_PG_BIGINT;
}

export function incrementRevision(current: Revision): Result<Revision, "invalid_revision" | "revision_overflow"> {
  if (!isValidRevision(current)) {
    return err("invalid_revision");
  }
  const parsed = BigInt(current);
  if (parsed >= MAX_PG_BIGINT) {
    return err("revision_overflow");
  }
  return ok((parsed + 1n).toString(10));
}

export function compareRevisions(left: Revision, right: Revision): Result<-1 | 0 | 1, "invalid_revision"> {
  if (!isValidRevision(left) || !isValidRevision(right)) {
    return err("invalid_revision");
  }
  const a = BigInt(left);
  const b = BigInt(right);
  return ok(a < b ? -1 : a > b ? 1 : 0);
}

export const isValidUuid = (value: unknown): value is string => typeof value === "string" && UUID_PATTERN.test(value);
export const isValidStrongETag = (value: unknown): value is ETag =>
  typeof value === "string" && !value.startsWith("W/") && STRONG_ETAG_PATTERN.test(value);
export const isValidMutationId = (value: unknown): value is string =>
  typeof value === "string" && MUTATION_ID_PATTERN.test(value);
export const isValidScopeIdentifier = (value: unknown): value is string =>
  typeof value === "string" && IDENTIFIER_PATTERN.test(value);

export function exceedsJsonDepth(value: unknown, maxDepth: number = MAX_JSON_DEPTH, depth = 0): boolean {
  if (depth > maxDepth) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some((item) => exceedsJsonDepth(item, maxDepth, depth + 1));
  }
  if (isRecord(value)) {
    return Object.values(value).some((item) => exceedsJsonDepth(item, maxDepth, depth + 1));
  }
  return false;
}

const KEY_SLOT_KEYS = new Set(["kdf", "iterations", "salt", "iv", "wrappedKey"]);
const KEYRING_V2_KEYS = new Set(["format", "version", "app", "env", "vaultId", "generation", "passphrase", "recovery"]);
const ENVELOPE_V2_KEYS = new Set([
  "format",
  "version",
  "app",
  "env",
  "vaultId",
  "generation",
  "context",
  "revision",
  "iv",
  "ciphertext",
]);
const STAMP_KEYS = new Set(["vaultId", "revision", "generation", "etag", "updatedAt", "deletedAt"]);

function hasOnlyAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(obj).every((key) => allowed.has(key));
}

function isCanonicalBase64Url(value: unknown, minLen: number, maxLen: number): value is string {
  return typeof value === "string" && value.length >= minLen && value.length <= maxLen && value.length % 4 !== 1 && BASE64URL_PATTERN.test(value);
}

function isValidKeySlotV2(raw: unknown): boolean {
  if (!isRecord(raw) || !hasOnlyAllowedKeys(raw, KEY_SLOT_KEYS)) {
    return false;
  }
  return (
    raw.kdf === "PBKDF2-SHA256" &&
    raw.iterations === 600_000 &&
    isCanonicalBase64Url(raw.salt, 22, 22) &&
    isCanonicalBase64Url(raw.iv, 16, 16) &&
    isCanonicalBase64Url(raw.wrappedKey, 64, 64)
  );
}

export function validateKeyringV2Shape(raw: unknown): Result<KeyringV2, "invalid_payload" | "unsupported_version" | "payload_too_large"> {
  if (exceedsJsonDepth(raw)) {
    return err("invalid_payload");
  }
  if (!isRecord(raw) || raw.format !== "atelier-keyring") {
    return err("invalid_payload");
  }
  if (typeof raw.version === "number" && raw.version !== 2) {
    return err("unsupported_version");
  }
  if (raw.version !== 2 || !hasOnlyAllowedKeys(raw, KEYRING_V2_KEYS)) {
    return err("invalid_payload");
  }
  if (
    !isValidScopeIdentifier(raw.app) ||
    !isValidScopeIdentifier(raw.env) ||
    !isValidUuid(raw.vaultId) ||
    !isValidUuid(raw.generation) ||
    !isValidKeySlotV2(raw.passphrase) ||
    !isValidKeySlotV2(raw.recovery)
  ) {
    return err("invalid_payload");
  }
  const bytes = utf8ByteLength(JSON.stringify(raw));
  if (bytes > MAX_KEYRING_BYTES) {
    return err("payload_too_large");
  }
  return ok(raw as unknown as KeyringV2);
}

export function validateEnvelopeV2Shape(
  raw: unknown,
): Result<EncryptedEnvelopeV2, "invalid_payload" | "unsupported_version" | "payload_too_large"> {
  if (exceedsJsonDepth(raw)) {
    return err("invalid_payload");
  }
  if (!isRecord(raw) || raw.format !== "atelier-e2e") {
    return err("invalid_payload");
  }
  if (typeof raw.version === "number" && raw.version !== 2) {
    return err("unsupported_version");
  }
  if (raw.version !== 2 || !hasOnlyAllowedKeys(raw, ENVELOPE_V2_KEYS)) {
    return err("invalid_payload");
  }
  if (
    !isValidScopeIdentifier(raw.app) ||
    !isValidScopeIdentifier(raw.env) ||
    !isValidUuid(raw.vaultId) ||
    !isValidUuid(raw.generation) ||
    typeof raw.context !== "string" ||
    raw.context.length > 64 ||
    !CONTEXT_PATTERN.test(raw.context) ||
    !isValidRevision(raw.revision) ||
    !isCanonicalBase64Url(raw.iv, 16, 16) ||
    !isCanonicalBase64Url(raw.ciphertext, 22, MAX_ENVELOPE_BYTES)
  ) {
    return err("invalid_payload");
  }
  const bytes = utf8ByteLength(JSON.stringify(raw));
  if (bytes > MAX_ENVELOPE_BYTES) {
    return err("payload_too_large");
  }
  return ok(raw as unknown as EncryptedEnvelopeV2);
}

export function parseVaultStamp(raw: unknown): Result<VaultStamp, "invalid_payload"> {
  if (!isRecord(raw) || !hasOnlyAllowedKeys(raw, STAMP_KEYS)) {
    return err("invalid_payload");
  }
  if (
    !isValidUuid(raw.vaultId) ||
    !isValidRevision(raw.revision) ||
    !isValidUuid(raw.generation) ||
    !isValidStrongETag(raw.etag) ||
    typeof raw.updatedAt !== "string" ||
    raw.updatedAt === "" ||
    (raw.deletedAt !== undefined && (typeof raw.deletedAt !== "string" || raw.deletedAt === ""))
  ) {
    return err("invalid_payload");
  }
  return ok({
    vaultId: raw.vaultId,
    revision: raw.revision,
    generation: raw.generation,
    etag: raw.etag,
    updatedAt: raw.updatedAt,
    ...(raw.deletedAt === undefined ? {} : { deletedAt: raw.deletedAt }),
  });
}

export function generateMutationId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

/** 既定の未接続リモートトランスポート（外部通信・認証情報なし・Ask first 厳守）。 */
export function createUnconfiguredRemoteSyncTransport(): RemoteSyncTransport {
  return {
    mode: "remote",
    session: () => Promise.resolve(err("not_configured")),
    reserveVaultId: () => Promise.resolve(err("not_configured")),
    getVault: () => Promise.resolve(err("not_configured")),
    createVault: () => Promise.resolve(err("not_configured")),
    putVault: () => Promise.resolve(err("not_configured")),
    resetVault: () => Promise.resolve(err("not_configured")),
    deleteVault: () => Promise.resolve(err("not_configured")),
    getMutationReceipt: () => Promise.resolve(err("not_configured")),
  };
}
