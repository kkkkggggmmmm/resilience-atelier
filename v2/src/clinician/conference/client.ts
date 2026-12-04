/**
 * 多視点カンファレンスのクライアント（spec/SPEC-clinician-formulation-os.md 第 4.2 節）。
 * - 外部送信は buildExternalPayload({ kind: "clinician_conference", caseId, topic }) のみ。
 * - 接続先がない・時間切れ（8 秒）・通信断・回数制限・出力検証ゲート不通過のときは、
 *   理由を添えて固定ディベート（医学レビュー未実施）へ無摩擦で切り替える。
 */
import { postConferenceRequest, type FetchLike, type TransportFailure } from "../../adapters/conferenceTransport.ts";
import { buildExternalPayload } from "../../shared/externalPayload.ts";
import type { ConferenceTopic, SyntheticCase } from "../model/caseTypes.ts";
import { validateConferenceOutput, type GateRejection, type ValidatedDebate } from "./gate.ts";

export type FallbackReason = "no_endpoint" | "invalid_payload" | "gate_rejected" | TransportFailure;

export type ConferenceResponse =
  | {
      readonly source: "ai";
      readonly debate: ValidatedDebate;
      readonly notice: string;
    }
  | {
      readonly source: "fixed";
      readonly debate: ConferenceTopic["fixedDebate"];
      readonly reason: FallbackReason;
      readonly notice: string;
      readonly rejections?: readonly GateRejection[];
    };

export interface ConferenceClientOptions {
  readonly syntheticCase: SyntheticCase;
  readonly topic: ConferenceTopic;
  /** 中継サーバー URL。未設定（既定ビルド）なら通信せず固定ディベートを返す。 */
  readonly endpoint?: string | undefined;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
}

const FALLBACK_NOTICES: Readonly<Record<FallbackReason, string>> = {
  no_endpoint: "AI 中継サーバーは未接続のため、固定ディベート（医学レビュー未実施）を表示しています。",
  invalid_payload: "送信形式の検査に通らなかったため、固定ディベート（医学レビュー未実施）を表示しています。",
  invalid_endpoint: "中継サーバーの接続先が安全でないため、固定ディベート（医学レビュー未実施）を表示しています。",
  timeout: "応答が 8 秒を超えたため、固定ディベート（医学レビュー未実施）へ切り替えました。",
  network_error: "通信できない状態のため、固定ディベート（医学レビュー未実施）を表示しています。",
  rate_limited: "AI 利用の上限に達したため、固定ディベート（医学レビュー未実施）へ切り替えました。",
  http_error: "中継サーバーで一時的な障害が起きたため、固定ディベート（医学レビュー未実施）へ切り替えました。",
  invalid_json: "応答の形式が読み取れなかったため、固定ディベート（医学レビュー未実施）へ切り替えました。",
  gate_rejected: "出力検証ゲート（事実 ID・数値・臨床ガード）を通過しなかったため、AI 出力を破棄し固定ディベート（医学レビュー未実施）へ切り替えました。",
};

const fallback = (
  topic: ConferenceTopic,
  reason: FallbackReason,
  rejections?: readonly GateRejection[],
): ConferenceResponse => ({
  source: "fixed",
  debate: topic.fixedDebate,
  reason,
  notice: FALLBACK_NOTICES[reason],
  ...(rejections === undefined ? {} : { rejections }),
});

/** 多視点ディベートを取得する。異常・未接続時は必ず固定ディベートへ切り替える。 */
export async function requestConferenceDebate(options: ConferenceClientOptions): Promise<ConferenceResponse> {
  const { syntheticCase, topic } = options;
  const endpoint = options.endpoint?.trim();
  if (endpoint === undefined || endpoint === "") {
    return fallback(topic, "no_endpoint");
  }

  const payload = buildExternalPayload({
    kind: "clinician_conference",
    caseId: syntheticCase.id,
    topic: topic.id,
  });
  if (!payload.ok) {
    return fallback(topic, "invalid_payload");
  }

  const transportOptions = {
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.fetchImpl === undefined ? {} : { fetchImpl: options.fetchImpl }),
  };
  const response = await postConferenceRequest(endpoint, payload.value, transportOptions);
  if (!response.ok) {
    return fallback(topic, response.error);
  }

  const gated = validateConferenceOutput(response.value, syntheticCase);
  if (!gated.ok) {
    return fallback(topic, "gate_rejected", gated.error);
  }

  return {
    source: "ai",
    debate: gated.value,
    notice: "AI が生成し、事実 ID・数値・臨床ガードの検証を通過した表示です（医学レビュー未実施）。",
  };
}
