/**
 * 多視点カンファレンス用の通信アダプタ（spec/SPEC-clinician-formulation-os.md 第 4.2 節）。
 * - 8 秒（既定）で打ち切り、時間切れ・通信断・HTTP エラー・回数制限（429）・JSON 破損を明確に区別する。
 * - 送るのは ExternalPayload だけ（症例本文や個人情報は載せない）。
 * - 例外は投げず Result で返す。ブラウザの fetch を隔離し、テストや Capacitor でも差し替え可能。
 */
import type { ExternalPayload } from "../shared/externalPayload.ts";
import { err, ok, type Result } from "../shared/result.ts";

export const DEFAULT_CONFERENCE_TIMEOUT_MS = 8_000;

export type TransportFailure =
  | "invalid_endpoint"
  | "timeout"
  | "network_error"
  | "rate_limited"
  | "http_error"
  | "invalid_json";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface TransportOptions {
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
}

function isAllowedEndpoint(endpoint: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return false;
  }
  if (parsed.protocol === "https:") {
    return true;
  }
  // ローカル開発・E2E 検証用のループバックのみ http を許可する。
  return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
}

function defaultFetch(): FetchLike | undefined {
  const candidate: unknown = Reflect.get(globalThis, "fetch");
  if (typeof candidate !== "function") {
    return undefined;
  }
  const fn = candidate as (this: unknown, input: string, init?: RequestInit) => Promise<Response>;
  return (input, init) => fn.call(globalThis, input, init);
}

/** 固定ペイロードを中継サーバーへ POST し、応答 JSON を返す。 */
export async function postConferenceRequest(
  endpoint: string,
  payload: ExternalPayload,
  options: TransportOptions = {},
): Promise<Result<unknown, TransportFailure>> {
  if (!isAllowedEndpoint(endpoint)) {
    return err("invalid_endpoint");
  }
  const fetchFn = options.fetchImpl ?? defaultFetch();
  if (fetchFn === undefined) {
    return err("network_error");
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_CONFERENCE_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutState = { expired: false };
  const timer = setTimeout(() => {
    timeoutState.expired = true;
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(payload),
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
  } catch {
    clearTimeout(timer);
    return err(timeoutState.expired ? "timeout" : "network_error");
  }
  clearTimeout(timer);

  if (response.status === 429) {
    return err("rate_limited");
  }
  if (!response.ok) {
    return err("http_error");
  }
  try {
    const data: unknown = await response.json();
    return ok(data);
  } catch {
    return err("invalid_json");
  }
}
