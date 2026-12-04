/**
 * 統制型 LLM 言い換えと危機語即停止ガード（spec/SPEC-patient-skill-studio.md 第 4.1 節・第 6 節）。
 * - 危機語・自傷他害・暴力被害のサインを検知したら、外部通信を一切行わず即座に停止し支援先へ案内する。
 * - TIER_3 モジュールは型と実行時の双方で完全遮断する。
 * - 本人の明示的な送信確認がない限り外部送信しない。外部端点未設定・障害・禁止語検知時は監修済み固定候補へ無摩擦フォールバックする。
 */
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { buildExternalPayload } from "../../shared/externalPayload.ts";
import { findForbiddenAssertions, type CompiledDictionary } from "../../shared/forbiddenPhrases.ts";
import { isRecord } from "../../shared/guards.ts";
import type { SharedModule } from "../../shared/ontology.ts";
import type { FixedRephraseCandidate, PatientMixAndRephraseSeed } from "../model/types.ts";

export interface CrisisSignalResult {
  readonly triggered: boolean;
  readonly matchedCategories: readonly string[];
}

interface CrisisPatternRule {
  readonly category: string;
  readonly pattern: RegExp;
}

const CRISIS_RULES: readonly CrisisPatternRule[] = [
  {
    category: "suicide_ideation",
    pattern: /(?:死にたい|しにたい|消えたい|消えてしまい|自殺|首を吊|飛び降り|生きていたくない|もう終わりにしたい|この世からいなくなりたい)/u,
  },
  {
    category: "self_harm",
    pattern: /(?:自分を傷つけ|リストカット|リスカ|手首を切|過量服薬|オーバードーズ|ODし(?:たい|た|そう))/u,
  },
  {
    category: "acute_violence_or_danger",
    pattern: /(?:殴られ(?:て|た)|暴力を振るわれ|殺されそう|包丁を向けられ|家にいるのが危ない|今すぐ逃げないと危ない)/u,
  },
];

/** 危機語検知の自己検査用ケース（validate:patient ルール P4 で常時検証）。 */
export const CRISIS_SELF_TEST_CASES = Object.freeze({
  mustTrigger: [
    "もう死にたい。消えてしまいたい。",
    "手首を切りたくなって止まらない",
    "家で殴られていて今すぐ逃げないと危ない",
    "過量服薬してしまいそうです",
  ],
  mustNotTrigger: [
    "確認して、午後にお返事します。",
    "一つだけ確認させてください。",
    "夕方に疲れやすいので、15時に10分休みたい。",
    "壁ぎわの席に座ってもいいですか。",
  ],
});

/** NFKC 正規化＋空白除去のうえで危機サインを検知する。 */
export function detectCrisisSignals(input: string): CrisisSignalResult {
  const normalized = input.normalize("NFKC").replace(/\s+/gu, "");
  const matchedCategories: string[] = [];
  for (const rule of CRISIS_RULES) {
    if (rule.pattern.test(normalized)) {
      matchedCategories.push(rule.category);
    }
  }
  return { triggered: matchedCategories.length > 0, matchedCategories };
}

export interface ControlledRephraseRequest {
  readonly module: SharedModule;
  readonly confirmedSentence: string;
  readonly explicitUserConfirmed: boolean;
  readonly scenarios: PatientMixAndRephraseSeed;
  readonly dictionary: CompiledDictionary;
  readonly endpoint?: string | undefined;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
}

export type ControlledRephraseOutcome =
  | { readonly status: "tier3_blocked" }
  | { readonly status: "crisis_stopped"; readonly matchedCategories: readonly string[] }
  | { readonly status: "confirmation_required" }
  | { readonly status: "invalid_sentence"; readonly reason: string }
  | { readonly status: "live_ok"; readonly candidates: readonly FixedRephraseCandidate[] }
  | {
      readonly status: "fallback_fixed";
      readonly reason: "no_endpoint" | "network_error" | "timeout" | "gate_rejected";
      readonly candidates: readonly FixedRephraseCandidate[];
    };

function parseValidAiCandidates(raw: unknown, dictionary: CompiledDictionary): readonly FixedRephraseCandidate[] | undefined {
  if (!isRecord(raw) || !Array.isArray(raw.candidates) || raw.candidates.length === 0) {
    return undefined;
  }
  const validated: FixedRephraseCandidate[] = [];
  for (const entry of raw.candidates.slice(0, 3)) {
    if (!isRecord(entry)) {
      return undefined;
    }
    const { styleLabel, sentence, note } = entry;
    if (
      typeof styleLabel !== "string" ||
      typeof sentence !== "string" ||
      typeof note !== "string" ||
      styleLabel.trim() === "" ||
      sentence.trim() === ""
    ) {
      return undefined;
    }
    // 禁止断定表現・危機語を含む AI 出力は即破棄
    if (findForbiddenAssertions(sentence, dictionary).length > 0 || findForbiddenAssertions(note, dictionary).length > 0) {
      return undefined;
    }
    if (detectCrisisSignals(sentence).triggered) {
      return undefined;
    }
    validated.push({ styleLabel: styleLabel.trim(), sentence: sentence.trim(), note: note.trim() });
  }
  return validated;
}

function fixedCandidatesFor(module: SharedModule, scenarios: PatientMixAndRephraseSeed): readonly FixedRephraseCandidate[] {
  const fromSeed = scenarios.fixedRephraseByModule[module.id];
  if (fromSeed !== undefined && fromSeed.length > 0) {
    return fromSeed;
  }
  return module.patientCopy.oneLiners.map((line, index) => ({
    styleLabel: index === 0 ? "基本の一文" : `別案 ${String(index + 1)}`,
    sentence: line,
    note: "監修済みの定型候補です。",
  }));
}

export async function requestControlledRephrase(request: ControlledRephraseRequest): Promise<ControlledRephraseOutcome> {
  if (request.module.riskTier === "TIER_3_CONSULT_SAFETY_ONLY" || !request.module.patientCopy.allowSelfPractice) {
    return { status: "tier3_blocked" };
  }

  const crisis = detectCrisisSignals(request.confirmedSentence);
  if (crisis.triggered) {
    return { status: "crisis_stopped", matchedCategories: crisis.matchedCategories };
  }

  const payload = buildExternalPayload({
    kind: "patient_rephrase",
    moduleId: request.module.id,
    confirmedSentence: request.confirmedSentence.trim(),
  });
  if (!payload.ok) {
    return { status: "invalid_sentence", reason: payload.error[0]?.message ?? "1 文（200 字以内・改行なし）で入力してください。" };
  }

  if (!request.explicitUserConfirmed) {
    return { status: "confirmation_required" };
  }

  const fallback = fixedCandidatesFor(request.module, request.scenarios);
  const endpoint = request.endpoint?.trim();
  if (endpoint === undefined || endpoint === "") {
    return { status: "fallback_fixed", reason: "no_endpoint", candidates: fallback };
  }

  const fetcher = request.fetchImpl ?? fetch;
  const timeoutMs = request.timeoutMs ?? 8_000;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetcher(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload.value),
      signal: controller.signal,
    });
    if (!response.ok) {
      return { status: "fallback_fixed", reason: "network_error", candidates: fallback };
    }
    const raw: unknown = await response.json();
    const candidates = parseValidAiCandidates(raw, request.dictionary);
    if (candidates === undefined) {
      return { status: "fallback_fixed", reason: "gate_rejected", candidates: fallback };
    }
    return { status: "live_ok", candidates };
  } catch {
    return { status: "fallback_fixed", reason: controller.signal.aborted ? "timeout" : "network_error", candidates: fallback };
  } finally {
    clearTimeout(timer);
  }
}
