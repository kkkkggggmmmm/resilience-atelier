/**
 * 同期 API 用の決定的正規化 JSON ハッシュと、不透明な強 ETag 生成・照合（W01）。
 * - キー順序の違いによる idempotency payload hash の曖昧性を排除する。
 * - ETag は recoveryEpoch・app・env・vaultId・generation・revision を HMAC-SHA256 で束縛し、
 *   復旧 epoch 更新時や別世代・別環境で古い ETag を確実に拒否（412）する。
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { ETag, Revision } from "../src/adapters/remoteSyncAdapter.ts";

/** オブジェクトのキーを再帰的に辞書順ソートして決定的な JSON 文字列を作る。 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${canonicalJson(val)}`).join(",")}}`;
}

export function sha256Base64Url(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("base64url");
}

export function computeNormalizedMutationDigest(input: {
  readonly operation: "create" | "put" | "reset" | "delete";
  readonly precondition: string;
  readonly payload: unknown;
}): string {
  return sha256Base64Url(canonicalJson(input));
}

export interface ETagBinding {
  readonly recoveryEpoch: string;
  readonly app: string;
  readonly env: string;
  readonly vaultId: string;
  readonly generation: string;
  readonly revision: Revision;
}

/** 不透明な強 ETag（`"<base64url>"`）。内部に平文メタデータを露出させず改ざんを検知する。 */
export function buildStrongETag(secret: string, binding: ETagBinding): ETag {
  const payload = canonicalJson({
    e: binding.recoveryEpoch,
    a: binding.app,
    n: binding.env,
    v: binding.vaultId,
    g: binding.generation,
    r: binding.revision,
  });
  const mac = createHmac("sha256", secret).update(payload, "utf8").digest("base64url");
  return `"v2-${mac}"`;
}

export function equalSecretText(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(`session:${token}`, "utf8").digest("base64url");
}
