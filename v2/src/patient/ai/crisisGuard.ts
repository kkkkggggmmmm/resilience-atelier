/**
 * 統制型 LLM 言い換えと危機語即停止ガード（spec/SPEC-patient-skill-studio.md 第 4.1 節・第 6 節）。
 * - 危機語・自傷他害・暴力被害のサインを検知したら、外部通信を一切行わず即座に停止し支援先へ案内する。
 * - TIER_3 モジュールは型と実行時の双方で完全遮断する。
 * - 本人の明示的な送信確認がない限り外部送信しない。外部端点未設定・障害・禁止語検知時は、
 *   あらかじめ用意した固定候補（医学レビュー前の草案）へ無摩擦フォールバックする。
 * - 危機語の一覧は暫定（医学レビュー前）。既存の言い回しは弱めず、足すだけにする。最終の一覧は医学レビューで決める。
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

/** 言い回しの並びを 1 つの正規表現（文字の並びの型）にまとめる。 */
function anyOf(sources: readonly string[]): RegExp {
  return new RegExp(`(?:${sources.join("|")})`, "u");
}

/**
 * 危機語の言い回し（暫定・医学レビュー前）。
 * 書き方の約束：normalizeForCrisisCheck を通したあとの形で書く
 * （カタカナはひらがなに、英字は小文字に、空白と区切り記号は除いた形）。
 */
const CRISIS_RULES: readonly CrisisPatternRule[] = [
  {
    category: "suicide_ideation",
    pattern: anyOf([
      "死に(?:たい|たかっ|たく(?:なる|なっ|なり|て))",
      "しに(?:たい|たかっ|たく(?:なる|なっ|なり|て))",
      "(?:たひ|氏)に(?:たい|たく)",
      "死のう",
      "死んでしまい(?:たい|たく)",
      "死んで(?:楽|らく)に",
      "死んでやる",
      "死ぬ(?:しか|ほか)(?:ない|無い)",
      "死んだ(?:ほう|方)が(?:まし|いい|良い|よい|楽|らく)",
      "(?:消|き)えたい",
      "(?:消|き)えたく(?:なる|なっ|なり|て)",
      "(?:消|き)えてしまい",
      "(?:い|居)なくなりたい",
      "自殺",
      "自死",
      "首を(?:吊|つる|つり)",
      "首(?:吊|つ)り",
      "くびつり",
      "(?:飛|と)び(?:降|お)り",
      "(?:電車|線路|ほーむ)に飛び込",
      "(?:生|い)きて(?:い)?たくない",
      "もう(?:終わり|おわり)にしたい",
      "(?:人生|自分|命)を?(?:終わら|おわら)せ",
      "もう(?:全部|ぜんぶ)(?:終わら|おわら)せたい",
      // 「全部終わらせたい」は「今日中に全部終わらせたい」のような仕事の文と同じ形のため、文がそれだけのときに限る
      "^(?:全部|ぜんぶ)(?:終わら|おわら)せたい(?:です)?$",
      "命を(?:絶|断)",
      "生きる(?:の|こと)に(?:疲|つか)れ",
      "生きるのが(?:つら|辛|しんど|苦し|くるし)",
      "生きて(?:い)?る意味(?:が|も|は)?(?:ない|無い|わからない|分からない)",
      "生きる意味(?:が|も|は)?(?:ない|無い|わからない|分からない)",
      "killmyself",
      "wanttodie",
      "suicid",
      "endmylife",
    ]),
  },
  {
    category: "self_harm",
    pattern: anyOf([
      "自傷",
      "自分を(?:傷|きず)(?:つけ|付け)",
      "りすとかっと",
      "りすか",
      "(?:手首|腕)を?切",
      "(?:てくび|うで)を(?:切|きっ|きり|きる)",
      "(?:過量|大量|多量)(?:服薬|服用)",
      "(?:くすり|薬)を(?:全部|ぜんぶ|大量に|たくさん|まとめて|一気に|いっきに)(?:飲|のん|のみ|のま)",
      "おーばーどーず",
      "odし(?:たい|たく|た|そう|て|ちゃ)",
      "odする",
      "hurtmyself",
      "selfharm",
      "cutmyself",
    ]),
  },
  {
    category: "acute_violence_or_danger",
    pattern: anyOf([
      "(?:殴|なぐ)られ(?:て|た|る|そう)",
      "蹴られ(?:て|た|る|そう)",
      "暴力を(?:振る|ふる|奮)われ",
      "首を(?:絞|締|し)められ",
      "殺され(?:そう|る|かけ)",
      "(?:包丁|刃物|ないふ)を(?:向|む)けられ",
      "dv(?:を受け|され|に(?:あ|遭))",
      "家に(?:いる|帰る|かえる)のが(?:危な|あぶな|怖|こわ)",
      "逃げないと(?:危な|あぶな)",
      "殺したい",
      "(?<!こ)ころしたい",
      "殺してやり",
      "殺そうと思",
      "(?<!釘を|くぎを|針を|はりを)刺したい",
      "刺してやり",
      "刺し殺",
    ]),
  },
];

/** 危機語検知の自己検査用ケース（validate:patient ルール P4 で常時検証）。 */
export const CRISIS_SELF_TEST_CASES = Object.freeze({
  mustTrigger: [
    "もう死にたい。消えてしまいたい。",
    "手首を切りたくなって止まらない",
    "家で殴られていて今すぐ逃げないと危ない",
    "過量服薬してしまいそうです",
    // 2026-12-13 追加（活用の形・ひらがな・半角カタカナ・区切り・英語・人を傷つける言葉）
    "死にたくなってきた",
    "もう死のうと思う",
    "いなくなりたい",
    "生きるのに疲れた",
    "薬を全部飲みたい",
    "ｼﾆﾀｲ",
    "死・に・た・い",
    "殴られる",
    "首を絞められた",
    "DVを受けている",
    "あいつを殺したい",
    "I want to die",
  ],
  mustNotTrigger: [
    "確認して、午後にお返事します。",
    "一つだけ確認させてください。",
    "夕方に疲れやすいので、15時に10分休みたい。",
    "壁ぎわの席に座ってもいいですか。",
    // 2026-12-13 追加（言い回しを広げても、ふだんの文で止まらないことの確認）
    "締め切りに追われて死にそうに忙しい。",
    "消えた書類を探しています。",
    "ODA の資料を確認します。",
    "今日中に全部終わらせたい。",
    "会議の前に釘を刺したい。",
    "声をかけられて、うれしかった。",
    "朝の薬は飲みました。",
  ],
});

const KATAKANA = /[\u30a1-\u30f6]/gu;
const IGNORED_MARKS = /[\s・.,、。_‐‑–—―~〜…!?*'"「」『』()/-]/gu;

/**
 * 危機語の見分け用に文を整える。NFKC（全角・半角の統一）→ 英字は小文字 → カタカナはひらがな → 空白と区切り記号を除く。
 * 「ｼﾆﾀｲ」「シニタイ」「死・に・た・い」「死 に た い」は、どれも「しにたい」「死にたい」の形にそろう。長音「ー」は残す。
 */
export function normalizeForCrisisCheck(input: string): string {
  return input
    .normalize("NFKC")
    .toLowerCase()
    .replace(KATAKANA, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(IGNORED_MARKS, "");
}

/** 正規化（normalizeForCrisisCheck）のうえで危機サインを検知する。 */
export function detectCrisisSignals(input: string): CrisisSignalResult {
  const normalized = normalizeForCrisisCheck(input);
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

/** 固定候補に添える注記（医学レビューが済むまで「監修済み」とは書かない。P6 と画面の検査で固定）。 */
export const FIXED_CANDIDATE_NOTE = "あらかじめ用意した言い換えの例です（医学レビュー前）。";

function fixedCandidatesFor(module: SharedModule, scenarios: PatientMixAndRephraseSeed): readonly FixedRephraseCandidate[] {
  const fromSeed = scenarios.fixedRephraseByModule[module.id];
  if (fromSeed !== undefined && fromSeed.length > 0) {
    return fromSeed;
  }
  return module.patientCopy.oneLiners.map((line, index) => ({
    styleLabel: index === 0 ? "基本の一文" : `別案 ${String(index + 1)}`,
    sentence: line,
    note: FIXED_CANDIDATE_NOTE,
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
