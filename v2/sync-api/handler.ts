/**
 * 当事者専用 任意 E2E 同期 HTTP ハンドラ（v2/sync-api/handler.ts — W01 / S01 仕様候補）。
 * - すべての応答に Cache-Control: no-store / X-Content-Type-Options: nosniff を強制。
 * - CORS 外部許可なし。変更系リクエストは厳格 Origin 検証・CSRF トークン照合・application/json・サイズ上限を必須化。
 * - クライアントが送る subject / accountId / nickname は一切認可根拠にせず、__Host-session Cookie から引いた
 *   サーバー側セッションのみで所有者を確定する。
 * - 破壊的操作（reset / delete）は直近 5 分以内の step-up 再認証を要求し、成功時に全セッションを失効させる。
 * - 既定では未接続・ローカルフィクスチャ専用（実クラウド・実課金・外部送信なし）。
 */
import { randomUUID } from "node:crypto";
import {
  exceedsJsonDepth,
  isValidMutationId,
  isValidStrongETag,
  isValidUuid,
  MAX_HTTP_BODY_BYTES,
  validateEnvelopeV2Shape,
  validateKeyringV2Shape,
  type RemoteError,
  type RemoteSyncTransport,
  type VaultStamp,
} from "../src/adapters/remoteSyncAdapter.ts";
import { isRecord } from "../src/shared/guards.ts";
import { err, ok, type Result } from "../src/shared/result.ts";
import { computeNormalizedMutationDigest, equalSecretText, hashSessionToken } from "./canonical.ts";
import type { SyncApiConfig, SyncRateLimiter, SyncSessionRecord } from "./types.ts";

export const SESSION_COOKIE_NAME = "__Host-atelier_sync";
const DEFAULT_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const DEFAULT_STEP_UP_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_RESERVATION_TTL_MS = 15 * 60 * 1000;
const DEFAULT_RECEIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RATE_LIMIT_BUCKETS = 4_096;

const CREATE_KEYS = new Set(["vaultId", "mutationId", "keyring", "envelope"]);
const PUT_KEYS = new Set(["mutationId", "envelope"]);
const RESET_KEYS = new Set(["mutationId", "keyring", "envelope"]);
const DELETE_KEYS = new Set(["mutationId"]);

const BASE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  pragma: "no-cache",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  vary: "Origin, Cookie",
};

const CLEAR_COOKIE_HEADER = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

/** 生パス（mutationId や任意文字列）を匿名メトリクスへ絶対に出さないための正規化ルート名。 */
function normalizeMetricRoute(method: string, pathname: string): string {
  if (method === "GET" && pathname === "/api/v1/session") return "GET /api/v1/session";
  if (method === "POST" && pathname === "/api/v1/vault/reserve") return "POST /api/v1/vault/reserve";
  if (method === "GET" && pathname === "/api/v1/vault") return "GET /api/v1/vault";
  if (method === "POST" && pathname === "/api/v1/vault") return "POST /api/v1/vault";
  if (method === "PUT" && pathname === "/api/v1/vault") return "PUT /api/v1/vault";
  if (method === "POST" && pathname === "/api/v1/vault/reset") return "POST /api/v1/vault/reset";
  if (method === "DELETE" && pathname === "/api/v1/vault") return "DELETE /api/v1/vault";
  if (method === "GET" && pathname.startsWith("/api/v1/mutations/")) return "GET /api/v1/mutations/:id";
  return `${method} /unknown`;
}

function errorStatusFor(code: RemoteError): number {
  switch (code) {
    case "invalid_payload":
    case "unsupported_version":
      return 400;
    case "unauthenticated":
      return 401;
    case "forbidden":
    case "reauth_required":
      return 403;
    case "vault_not_found":
      return 404;
    case "idempotency_mismatch":
      return 409;
    case "conflict":
      return 412;
    case "payload_too_large":
      return 413;
    case "precondition_required":
      return 428;
    case "rate_limited":
      return 429;
    case "maintenance":
    case "not_configured":
    case "storage_error":
    case "network_error":
    default:
      return 503;
  }
}

function parseCookie(header: string | null, name: string): string | undefined {
  if (header === null || header.trim() === "") {
    return undefined;
  }
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) {
      continue;
    }
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const value = part.slice(idx + 1).trim();
      return value === "" ? undefined : value;
    }
  }
  return undefined;
}

export function createSyncMemoryRateLimiter(options: { readonly maxRequests: number; readonly windowMs: number }): SyncRateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return {
    allow: (clientKey, nowMs) => {
      if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
        for (const [k, v] of buckets.entries()) {
          if (nowMs >= v.resetAt) {
            buckets.delete(k);
          }
        }
        if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) {
            buckets.delete(oldestKey);
          }
        }
      }
      const entry = buckets.get(clientKey);
      if (entry === undefined || nowMs >= entry.resetAt) {
        buckets.set(clientKey, { count: 1, resetAt: nowMs + options.windowMs });
        return true;
      }
      if (entry.count >= options.maxRequests) {
        return false;
      }
      entry.count += 1;
      return true;
    },
  };
}

/** ストリーム単位で上限バイト超過を即打ち切る JSON 読込（chunked/細工 Content-Length による OOM 防止）。 */
async function readBoundedJson(
  request: Request,
  allowedTopLevelKeys: ReadonlySet<string>,
): Promise<Result<Record<string, unknown>, "invalid_payload" | "payload_too_large" | "unsupported_media_type">> {
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    return err("unsupported_media_type");
  }
  const declaredLen = request.headers.get("content-length");
  if (declaredLen !== null) {
    if (!/^[0-9]+$/u.test(declaredLen.trim())) {
      return err("invalid_payload");
    }
    if (Number(declaredLen.trim()) > MAX_HTTP_BODY_BYTES) {
      return err("payload_too_large");
    }
  }
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  if (request.body !== null) {
    const reader = request.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        totalBytes += value.byteLength;
        if (totalBytes > MAX_HTTP_BODY_BYTES) {
          await reader.cancel();
          return err("payload_too_large");
        }
        chunks.push(value);
      }
    } catch {
      return err("invalid_payload");
    }
  }
  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(combined)) as unknown;
  } catch {
    return err("invalid_payload");
  }
  if (!isRecord(parsed) || exceedsJsonDepth(parsed)) {
    return err("invalid_payload");
  }
  for (const key of Object.keys(parsed)) {
    if (!allowedTopLevelKeys.has(key)) {
      return err("invalid_payload");
    }
  }
  return ok(parsed);
}

export function createSyncApiHandler(config: SyncApiConfig): { readonly fetch: (request: Request) => Promise<Response> } {
  const now = config.now ?? (() => Date.now());
  const idleTimeoutMs = config.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const stepUpWindowMs = config.stepUpWindowMs ?? DEFAULT_STEP_UP_WINDOW_MS;
  const reservationTtlMs = config.reservationTtlMs ?? DEFAULT_RESERVATION_TTL_MS;
  const receiptTtlMs = config.receiptTtlMs ?? DEFAULT_RECEIPT_TTL_MS;

  const respond = (
    requestId: string,
    route: string,
    started: number,
    status: number,
    body: unknown,
    extraHeaders?: Readonly<Record<string, string>>,
    errorCode?: string,
  ): Response => {
    config.onMetric?.({
      requestId,
      route,
      status,
      ...(errorCode === undefined ? {} : { errorCode }),
      durationMs: Math.max(0, now() - started),
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { ...BASE_SECURITY_HEADERS, "x-request-id": requestId, ...extraHeaders },
    });
  };

  const fail = (
    requestId: string,
    route: string,
    started: number,
    status: number,
    code: string,
    extraHeaders?: Readonly<Record<string, string>>,
  ): Response => respond(requestId, route, started, status, { error: code, requestId }, extraHeaders, code);

  const authenticate = async (
    request: Request,
    nowMs: number,
  ): Promise<Result<SyncSessionRecord, "unauthenticated">> => {
    const token = parseCookie(request.headers.get("cookie"), SESSION_COOKIE_NAME);
    if (token === undefined) {
      return err("unauthenticated");
    }
    const tokenHash = hashSessionToken(token);
    const session = await config.store.getSessionByTokenHash(tokenHash, config.app, config.env, nowMs);
    if (session === undefined || nowMs - session.lastSeenAtMs > idleTimeoutMs) {
      return err("unauthenticated");
    }
    await config.store.touchSession?.(tokenHash, config.app, config.env, nowMs);
    return ok(session);
  };

  const checkOriginAndCsrf = (request: Request, session: SyncSessionRecord): boolean => {
    const origin = request.headers.get("origin");
    if (origin !== config.allowedOrigin) {
      return false;
    }
    const csrf = request.headers.get("x-csrf-token");
    if (csrf === null || !equalSecretText(csrf, session.csrfToken)) {
      return false;
    }
    return true;
  };

  return {
    fetch: async (request: Request): Promise<Response> => {
      const started = now();
      const requestId = randomUUID();
      const url = new URL(request.url);
      const route = normalizeMetricRoute(request.method, url.pathname);

      // 許可された当事者専用 Origin 以外へのリクエストを拒否
      if (url.origin !== config.allowedOrigin) {
        return fail(requestId, route, started, 403, "forbidden");
      }

      // URL クエリに認証情報・vault 識別子を載せる使い方を拒否
      if (url.search !== "") {
        return fail(requestId, route, started, 400, "invalid_payload");
      }

      // 認証前レート制限：未検証 Cookie でバケット分裂・既存バケット追い出しを起こせないよう、
      // 信頼できるクライアント識別子（未指定時は共有 anonymous バケット）のみで制限する。
      const rawClientIp =
        request.headers.get("cf-connecting-ip") ??
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        "";
      const preAuthKey = rawClientIp !== "" ? `ip:${rawClientIp.slice(0, 64)}` : "ip:unauthenticated-client";
      if (!config.rateLimiter.allow(preAuthKey, started)) {
        return fail(requestId, route, started, 429, "rate_limited");
      }

      const authRes = await authenticate(request, started);
      if (!authRes.ok) {
        return fail(requestId, route, started, 401, "unauthenticated");
      }
      const session = authRes.value;

      // 認証後レート制限：検証済みセッションの subject 単位で独立バケットを適用
      if (!config.rateLimiter.allow(`subj:${session.subject}`, started)) {
        return fail(requestId, route, started, 429, "rate_limited");
      }

      const ctx = {
        app: config.app,
        env: config.env,
        subject: session.subject,
        nowMs: started,
        etagSecret: config.etagSecret,
      };

      // GET /api/v1/session
      if (request.method === "GET" && url.pathname === "/api/v1/session") {
        const reservation = await config.store.getActiveReservation(ctx);
        return respond(requestId, route, started, 200, {
          subject: session.subject,
          expiresAt: new Date(session.expiresAtMs).toISOString(),
          ...(reservation === undefined ? {} : { reservedVaultId: reservation.vaultId }),
        });
      }

      // GET /api/v1/vault
      if (request.method === "GET" && url.pathname === "/api/v1/vault") {
        const res = await config.store.getActiveVault(ctx);
        if (!res.ok) {
          return fail(requestId, route, started, errorStatusFor(res.error), res.error);
        }
        if (res.value === undefined) {
          return fail(requestId, route, started, 404, "vault_not_found");
        }
        return respond(requestId, route, started, 200, res.value, { etag: res.value.etag });
      }

      // GET /api/v1/mutations/:id
      if (request.method === "GET" && url.pathname.startsWith("/api/v1/mutations/")) {
        const mutationId = url.pathname.slice("/api/v1/mutations/".length);
        if (!isValidMutationId(mutationId)) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const rec = await config.store.getMutationReceipt(ctx, mutationId);
        if (!rec.ok) {
          return fail(requestId, route, started, errorStatusFor(rec.error), rec.error);
        }
        if (rec.value === undefined) {
          return fail(requestId, route, started, 404, "vault_not_found");
        }
        return respond(requestId, route, started, 200, rec.value);
      }

      // 変更系エンドポイント共通：厳格 Origin ＋ CSRF 検証
      if (request.method === "POST" || request.method === "PUT" || request.method === "DELETE") {
        if (!checkOriginAndCsrf(request, session)) {
          return fail(requestId, route, started, 403, "forbidden");
        }
      }

      // POST /api/v1/vault/reserve（空ボディ許可または JSON 空オブジェクト {} のみ許可）
      if (request.method === "POST" && url.pathname === "/api/v1/vault/reserve") {
        const contentLen = request.headers.get("content-length");
        const contentType = request.headers.get("content-type");
        if ((contentLen !== null && contentLen !== "0") || contentType !== null || request.body !== null) {
          const emptyBodyRes = await readBoundedJson(request, new Set<string>());
          if (!emptyBodyRes.ok) {
            return fail(
              requestId,
              route,
              started,
              emptyBodyRes.error === "unsupported_media_type"
                ? 415
                : emptyBodyRes.error === "payload_too_large"
                  ? 413
                  : 400,
              emptyBodyRes.error,
            );
          }
        }
        const reserved = await config.store.reserveVaultId(ctx, reservationTtlMs);
        if (!reserved.ok) {
          return fail(requestId, route, started, errorStatusFor(reserved.error), reserved.error);
        }
        return respond(requestId, route, started, 200, reserved.value);
      }

      // POST /api/v1/vault（新規作成：If-None-Match: * 必須）
      if (request.method === "POST" && url.pathname === "/api/v1/vault") {
        if (request.headers.get("if-none-match") !== "*") {
          return fail(requestId, route, started, 428, "precondition_required");
        }
        const bodyRes = await readBoundedJson(request, CREATE_KEYS);
        if (!bodyRes.ok) {
          return fail(
            requestId,
            route,
            started,
            bodyRes.error === "unsupported_media_type" ? 415 : bodyRes.error === "payload_too_large" ? 413 : 400,
            bodyRes.error,
          );
        }
        const { vaultId, mutationId, keyring, envelope } = bodyRes.value;
        if (!isValidUuid(vaultId) || !isValidMutationId(mutationId)) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const kr = validateKeyringV2Shape(keyring);
        if (!kr.ok) {
          return fail(requestId, route, started, errorStatusFor(kr.error), kr.error);
        }
        const env = validateEnvelopeV2Shape(envelope);
        if (!env.ok) {
          return fail(requestId, route, started, errorStatusFor(env.error), env.error);
        }
        if (
          kr.value.app !== config.app ||
          kr.value.env !== config.env ||
          kr.value.vaultId !== vaultId ||
          env.value.app !== config.app ||
          env.value.env !== config.env ||
          env.value.vaultId !== vaultId ||
          kr.value.generation !== env.value.generation ||
          env.value.revision !== "1"
        ) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const payloadDigest = computeNormalizedMutationDigest({
          operation: "create",
          precondition: "*",
          payload: { vaultId, keyring: kr.value, envelope: env.value },
        });
        const writeRes = await config.store.createVaultAtomic(ctx, {
          vaultId,
          keyring: kr.value,
          envelope: env.value,
          mutationId,
          payloadDigest,
          receiptTtlMs,
        });
        if (!writeRes.ok) {
          return fail(requestId, route, started, errorStatusFor(writeRes.error), writeRes.error);
        }
        return respond(requestId, route, started, writeRes.value.status, writeRes.value.stamp, { etag: writeRes.value.stamp.etag });
      }

      // PUT /api/v1/vault（envelope 更新のみ・If-Match 必須・鍵束変更不可）
      if (request.method === "PUT" && url.pathname === "/api/v1/vault") {
        const ifMatch = request.headers.get("if-match");
        if (ifMatch === null || ifMatch.trim() === "") {
          return fail(requestId, route, started, 428, "precondition_required");
        }
        if (!isValidStrongETag(ifMatch)) {
          return fail(requestId, route, started, 412, "conflict");
        }
        const bodyRes = await readBoundedJson(request, PUT_KEYS);
        if (!bodyRes.ok) {
          return fail(
            requestId,
            route,
            started,
            bodyRes.error === "unsupported_media_type" ? 415 : bodyRes.error === "payload_too_large" ? 413 : 400,
            bodyRes.error,
          );
        }
        const { mutationId, envelope } = bodyRes.value;
        if (!isValidMutationId(mutationId)) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const env = validateEnvelopeV2Shape(envelope);
        if (!env.ok) {
          return fail(requestId, route, started, errorStatusFor(env.error), env.error);
        }
        if (env.value.app !== config.app || env.value.env !== config.env) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const payloadDigest = computeNormalizedMutationDigest({
          operation: "put",
          precondition: ifMatch,
          payload: { envelope: env.value },
        });
        const writeRes = await config.store.putVaultAtomic(ctx, {
          ifMatch,
          envelope: env.value,
          mutationId,
          payloadDigest,
          receiptTtlMs,
        });
        if (!writeRes.ok) {
          return fail(requestId, route, started, errorStatusFor(writeRes.error), writeRes.error);
        }
        return respond(requestId, route, started, writeRes.value.status, writeRes.value.stamp, { etag: writeRes.value.stamp.etag });
      }

      // POST /api/v1/vault/reset（原子的鍵再初期化・step-up 必須・旧セッション全失効）
      if (request.method === "POST" && url.pathname === "/api/v1/vault/reset") {
        if (started - session.stepUpAuthAtMs > stepUpWindowMs) {
          return fail(requestId, route, started, 403, "reauth_required");
        }
        const ifMatch = request.headers.get("if-match");
        if (ifMatch === null || ifMatch.trim() === "") {
          return fail(requestId, route, started, 428, "precondition_required");
        }
        if (!isValidStrongETag(ifMatch)) {
          return fail(requestId, route, started, 412, "conflict");
        }
        const bodyRes = await readBoundedJson(request, RESET_KEYS);
        if (!bodyRes.ok) {
          return fail(
            requestId,
            route,
            started,
            bodyRes.error === "unsupported_media_type" ? 415 : bodyRes.error === "payload_too_large" ? 413 : 400,
            bodyRes.error,
          );
        }
        const { mutationId, keyring, envelope } = bodyRes.value;
        if (!isValidMutationId(mutationId)) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const kr = validateKeyringV2Shape(keyring);
        if (!kr.ok) {
          return fail(requestId, route, started, errorStatusFor(kr.error), kr.error);
        }
        const env = validateEnvelopeV2Shape(envelope);
        if (!env.ok) {
          return fail(requestId, route, started, errorStatusFor(env.error), env.error);
        }
        if (
          kr.value.app !== config.app ||
          kr.value.env !== config.env ||
          env.value.app !== config.app ||
          env.value.env !== config.env ||
          kr.value.vaultId !== env.value.vaultId ||
          kr.value.generation !== env.value.generation
        ) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const payloadDigest = computeNormalizedMutationDigest({
          operation: "reset",
          precondition: ifMatch,
          payload: { keyring: kr.value, envelope: env.value },
        });
        const writeRes = await config.store.resetVaultAtomic(ctx, {
          ifMatch,
          keyring: kr.value,
          envelope: env.value,
          mutationId,
          payloadDigest,
          receiptTtlMs,
        });
        if (!writeRes.ok) {
          return fail(requestId, route, started, errorStatusFor(writeRes.error), writeRes.error);
        }
        return respond(requestId, route, started, writeRes.value.status, writeRes.value.stamp, {
          etag: writeRes.value.stamp.etag,
          "set-cookie": CLEAR_COOKIE_HEADER,
        });
      }

      // DELETE /api/v1/vault（永続 tombstone 削除・step-up 必須・旧セッション全失効）
      if (request.method === "DELETE" && url.pathname === "/api/v1/vault") {
        if (started - session.stepUpAuthAtMs > stepUpWindowMs) {
          return fail(requestId, route, started, 403, "reauth_required");
        }
        const ifMatch = request.headers.get("if-match");
        if (ifMatch === null || ifMatch.trim() === "") {
          return fail(requestId, route, started, 428, "precondition_required");
        }
        if (!isValidStrongETag(ifMatch)) {
          return fail(requestId, route, started, 412, "conflict");
        }
        const bodyRes = await readBoundedJson(request, DELETE_KEYS);
        if (!bodyRes.ok) {
          return fail(
            requestId,
            route,
            started,
            bodyRes.error === "unsupported_media_type" ? 415 : bodyRes.error === "payload_too_large" ? 413 : 400,
            bodyRes.error,
          );
        }
        const { mutationId } = bodyRes.value;
        if (!isValidMutationId(mutationId)) {
          return fail(requestId, route, started, 400, "invalid_payload");
        }
        const payloadDigest = computeNormalizedMutationDigest({
          operation: "delete",
          precondition: ifMatch,
          payload: { delete: true },
        });
        const writeRes = await config.store.deleteVaultAtomic(ctx, {
          ifMatch,
          mutationId,
          payloadDigest,
          receiptTtlMs,
        });
        if (!writeRes.ok) {
          return fail(requestId, route, started, errorStatusFor(writeRes.error), writeRes.error);
        }
        return respond(requestId, route, started, writeRes.value.status, writeRes.value.stamp, {
          etag: writeRes.value.stamp.etag,
          "set-cookie": CLEAR_COOKIE_HEADER,
        });
      }

      return fail(requestId, route, started, 404, "vault_not_found");
    },
  };
}

/**
 * W01 オフライン検証専用：インプロセス HTTP ハンドラへ直結する RemoteSyncTransport フィクスチャ。
 * 実ネットワーク通信・クラウド接続は一切行わない。
 */
export function createInProcessRemoteSyncTransport(params: {
  readonly handler: { readonly fetch: (request: Request) => Promise<Response> };
  readonly origin: string;
  readonly getAuthHeaders: () => { readonly cookie?: string; readonly csrfToken?: string };
  readonly dropNextResponse?: () => boolean;
}): RemoteSyncTransport {
  const mapError = async (res: Response): Promise<RemoteError> => {
    try {
      const data = (await res.json()) as { error?: string };
      if (typeof data.error === "string") {
        return data.error as RemoteError;
      }
    } catch {
      // fall through
    }
    if (res.status === 401) return "unauthenticated";
    if (res.status === 403) return "forbidden";
    if (res.status === 404) return "vault_not_found";
    if (res.status === 409) return "idempotency_mismatch";
    if (res.status === 412) return "conflict";
    if (res.status === 413) return "payload_too_large";
    if (res.status === 428) return "precondition_required";
    if (res.status === 429) return "rate_limited";
    return "network_error";
  };

  const call = async (method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<Result<Response, RemoteError>> => {
    const auth = params.getAuthHeaders();
    const merged: Record<string, string> = {
      origin: params.origin,
      ...(auth.cookie === undefined ? {} : { cookie: auth.cookie }),
      ...(auth.csrfToken === undefined ? {} : { "x-csrf-token": auth.csrfToken }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    };
    const req = new Request(`${params.origin}${path}`, {
      method,
      headers: merged,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const res = await params.handler.fetch(req);
    // 応答喪失（通信断）のシミュレーション：サーバー処理完了後にクライアントへ応答が届かなかった場合
    if (params.dropNextResponse?.() === true) {
      return err("unknown_commit");
    }
    return ok(res);
  };

  return {
    mode: "remote",
    session: async () => {
      const res = await call("GET", "/api/v1/session", {});
      if (!res.ok) return res;
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as { subject: string; expiresAt: string; reservedVaultId?: string });
    },
    reserveVaultId: async () => {
      const res = await call("POST", "/api/v1/vault/reserve", {});
      if (!res.ok) return res;
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as { vaultId: string; expiresAt: string });
    },
    getVault: async () => {
      const res = await call("GET", "/api/v1/vault", {});
      if (!res.ok) return res;
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as Awaited<ReturnType<RemoteSyncTransport["getVault"]>> extends Result<infer T, RemoteError> ? T : never);
    },
    createVault: async (input) => {
      const res = await call("POST", "/api/v1/vault", { "if-none-match": input.ifNoneMatch }, {
        vaultId: input.vaultId,
        mutationId: input.mutationId,
        keyring: input.keyring,
        envelope: input.envelope,
      });
      if (!res.ok) return res;
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as VaultStamp);
    },
    putVault: async (input) => {
      const res = await call("PUT", "/api/v1/vault", { "if-match": input.ifMatch }, {
        mutationId: input.mutationId,
        envelope: input.envelope,
      });
      if (!res.ok) return res;
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as VaultStamp);
    },
    resetVault: async (input) => {
      const res = await call("POST", "/api/v1/vault/reset", { "if-match": input.ifMatch }, {
        mutationId: input.mutationId,
        keyring: input.keyring,
        envelope: input.envelope,
      });
      if (!res.ok) return res;
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as VaultStamp);
    },
    deleteVault: async (input) => {
      const res = await call("DELETE", "/api/v1/vault", { "if-match": input.ifMatch }, {
        mutationId: input.mutationId,
      });
      if (!res.ok) return res;
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as VaultStamp);
    },
    getMutationReceipt: async (mutationId) => {
      const res = await call("GET", `/api/v1/mutations/${mutationId}`, {});
      if (!res.ok) return res;
      if (res.value.status === 404) return ok(undefined);
      if (!res.value.ok) return err(await mapError(res.value));
      return ok((await res.value.json()) as Awaited<ReturnType<RemoteSyncTransport["getMutationReceipt"]>> extends Result<infer T, RemoteError> ? T : never);
    },
  };
}
