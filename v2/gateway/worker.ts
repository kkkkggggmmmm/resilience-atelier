/**
 * Cloudflare Workers 形式の多視点カンファレンス中継サーバー（v2/gateway/worker.ts）。
 * - 受け取るのは { kind: "clinician_conference", caseId, topic } のみ（buildExternalPayload で厳格検査）。
 * - 症例 JSON から参照文脈を組み立て、差し替え可能な AI 部品を呼び、出力を validateConferenceOutput で検証してから返す。
 * - リクエスト・応答の本文はログに残さず、匿名メトリクスだけを発行する。
 * - 既定 export は AI 部品未設定のため 503 を返す（無断で外部 API や課金接続を行わない）。
 */
import { validateConferenceOutput, type ValidatedDebate } from "../src/clinician/conference/gate.ts";
import { buildExternalPayload } from "../src/shared/externalPayload.ts";
import { buildGroundedContext } from "./context.ts";
import type { DebateCache, GatewayConfig, GatewayMetricEvent, RateLimiter } from "./types.ts";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
} as const;

const jsonResponse = (body: unknown, status: number): Response =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

export interface MemoryRateLimiterOptions {
  readonly maxRequests: number;
  readonly windowMs: number;
}

/** 固定ウィンドウのメモリ内レート制限（テストおよび単一ワーカー試作用）。 */
export function createMemoryRateLimiter(options: MemoryRateLimiterOptions): RateLimiter {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return {
    allow: (clientKey, nowMs) => {
      const current = buckets.get(clientKey);
      if (current === undefined || nowMs >= current.resetAt) {
        buckets.set(clientKey, { count: 1, resetAt: nowMs + options.windowMs });
        return true;
      }
      if (current.count >= options.maxRequests) {
        return false;
      }
      current.count += 1;
      return true;
    },
  };
}

export interface MemoryDebateCacheOptions {
  readonly ttlMs: number;
}

/** 検証ゲート通過済みの定型論点応答だけを TTL 付きで保持するインメモリキャッシュ。 */
export function createMemoryDebateCache(options: MemoryDebateCacheOptions): DebateCache {
  const entries = new Map<string, { readonly debate: ValidatedDebate; readonly expiresAt: number }>();
  return {
    get: (cacheKey, nowMs) => {
      const entry = entries.get(cacheKey);
      if (entry === undefined) {
        return undefined;
      }
      if (nowMs >= entry.expiresAt) {
        entries.delete(cacheKey);
        return undefined;
      }
      return entry.debate;
    },
    set: (cacheKey, debate, nowMs) => {
      entries.set(cacheKey, { debate, expiresAt: nowMs + options.ttlMs });
    },
  };
}

function clientIdentifier(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anonymous";
}

export function createGatewayHandler(config: GatewayConfig): { readonly fetch: (request: Request) => Promise<Response> } {
  const caseById = new Map(config.cases.map((item) => [item.id, item]));
  const now = config.now ?? (() => Date.now());

  const emit = (event: GatewayMetricEvent): void => {
    config.onMetric?.(event);
  };

  return {
    fetch: async (request: Request): Promise<Response> => {
      const started = now();
      if (request.method !== "POST") {
        emit({ outcome: "invalid_request", durationMs: now() - started });
        return jsonResponse({ error: "method_not_allowed" }, 405);
      }

      if (!config.rateLimiter.allow(clientIdentifier(request), started)) {
        emit({ outcome: "rate_limited", durationMs: now() - started });
        return jsonResponse({ error: "rate_limited", fallback: "fixed_debate" }, 429);
      }

      if (config.provider === undefined) {
        emit({ outcome: "unconfigured", durationMs: now() - started });
        return jsonResponse({ error: "provider_not_configured", fallback: "fixed_debate" }, 503);
      }

      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        emit({ outcome: "invalid_request", durationMs: now() - started });
        return jsonResponse({ error: "invalid_json" }, 400);
      }

      const payload = buildExternalPayload(rawBody);
      if (!payload.ok || payload.value.kind !== "clinician_conference") {
        emit({ outcome: "invalid_request", durationMs: now() - started });
        return jsonResponse({ error: "invalid_payload" }, 400);
      }

      const { caseId, topic: topicId } = payload.value;
      const syntheticCase = caseById.get(caseId);
      const topic = syntheticCase?.conference.topics.find((item) => item.id === topicId);
      if (syntheticCase === undefined || topic === undefined) {
        emit({ outcome: "not_found", caseId, topicId, durationMs: now() - started });
        return jsonResponse({ error: "not_found" }, 404);
      }

      const cacheKey = `${caseId}:${topicId}`;
      const cached = config.cache?.get(cacheKey, started);
      if (cached !== undefined) {
        emit({ outcome: "ok", caseId, topicId, cacheHit: true, durationMs: now() - started });
        return jsonResponse(cached, 200);
      }

      const grounded = buildGroundedContext(syntheticCase, topic);
      let aiRaw: unknown;
      try {
        aiRaw = await config.provider.generate(grounded);
      } catch {
        emit({ outcome: "provider_error", caseId, topicId, durationMs: now() - started });
        return jsonResponse({ error: "provider_error", fallback: "fixed_debate" }, 503);
      }

      const gated = validateConferenceOutput(aiRaw, syntheticCase);
      if (!gated.ok) {
        const rejectionKinds = [...new Set(gated.error.map((r) => r.kind))];
        emit({ outcome: "gate_rejected", caseId, topicId, rejectionKinds, durationMs: now() - started });
        return jsonResponse({ error: "gate_rejected", fallback: "fixed_debate", rejectionKinds }, 502);
      }

      config.cache?.set(cacheKey, gated.value, now());
      emit({ outcome: "ok", caseId, topicId, cacheHit: false, durationMs: now() - started });
      return jsonResponse(gated.value, 200);
    },
  };
}

/** 既定の Workers エクスポート（外部 AI 未接続・課金なし。接続確定は Ask first）。 */
const defaultHandler = createGatewayHandler({
  cases: [],
  rateLimiter: createMemoryRateLimiter({ maxRequests: 30, windowMs: 60_000 }),
});

export default defaultHandler;
