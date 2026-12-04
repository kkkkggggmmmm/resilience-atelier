/**
 * Cloudflare Workers 形式の中継サーバー（v2/gateway/）の型契約。
 * 実際の外部 AI 接続・API キー・課金設定は Ask first の範囲のため、AI 呼び出しは差し替え可能な部品として定義し、
 * テストでは代役 AI（stub）で検証する。
 */
import type { GateRejectionKind, ValidatedDebate } from "../src/clinician/conference/gate.ts";
import type { CaseFact, SyntheticCase } from "../src/clinician/model/caseTypes.ts";
import type { SyntheticCaseId } from "../src/clinician/model/types.ts";

export interface GroundedConferenceContext {
  readonly caseId: SyntheticCaseId;
  readonly topicId: string;
  readonly topicQuestion: string;
  readonly facts: readonly CaseFact[];
  readonly forbiddenLeaps: readonly string[];
  readonly promptText: string;
}

export interface ConferenceAiProvider {
  readonly generate: (context: GroundedConferenceContext) => Promise<unknown>;
}

export interface RateLimiter {
  readonly allow: (clientKey: string, nowMs: number) => boolean;
}

/** 検証ゲート通過済みの定型論点応答を保持するキャッシュ（spec/SPEC-architecture-and-roadmap.md 第 4 節）。 */
export interface DebateCache {
  readonly get: (cacheKey: string, nowMs: number) => ValidatedDebate | undefined;
  readonly set: (cacheKey: string, debate: ValidatedDebate, nowMs: number) => void;
}

/** 匿名メトリクス。リクエスト本文や生成文章は一切記録しない（spec/SPEC-architecture-and-roadmap.md 第 3.4 節）。 */
export interface GatewayMetricEvent {
  readonly outcome: "ok" | "invalid_request" | "not_found" | "rate_limited" | "gate_rejected" | "provider_error" | "unconfigured";
  readonly caseId?: string;
  readonly topicId?: string;
  readonly cacheHit?: boolean;
  readonly rejectionKinds?: readonly GateRejectionKind[];
  readonly durationMs: number;
}

export interface GatewayConfig {
  readonly cases: readonly SyntheticCase[];
  readonly provider?: ConferenceAiProvider;
  readonly rateLimiter: RateLimiter;
  readonly cache?: DebateCache;
  readonly onMetric?: (event: GatewayMetricEvent) => void;
  readonly now?: () => number;
}
