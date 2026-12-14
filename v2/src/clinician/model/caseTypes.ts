/**
 * 医療者版の内容データ（完全合成症例・根拠台帳・動的図解）の形と型。
 * 出典: spec/SPEC-clinician-formulation-os.md 第 3〜5 節。
 *
 * 形（スキーマ）を正本にして、型はそこから作る（形と型がずれないように）。
 * 意味のルール（必須 5 項目・事実の参照整合・証拠水準ごとの表示ルール・処方に関する記述の禁止など）は contentCheck.ts が受け持つ。
 */
import { array, boolean, literal, number, object, oneOf, optional, string, type Infer } from "../../shared/schema.ts";
import { EVIDENCE_LEVELS, FORMULATION_LAYERS, SYNTHETIC_CASE_IDS, type FormulationLayer } from "./types.ts";

// ------------------------------------------------------------------ 選択肢
/** 症例ブリーフの 5 つの区分（第 4.1 節 Step 1）。 */
export const FACT_SECTIONS = ["chief_complaint", "cross_sectional", "longitudinal", "physical_medication", "life_environment"] as const;
export type FactSection = (typeof FACT_SECTIONS)[number];
export const FACT_SECTION_LABELS: Readonly<Record<FactSection, string>> = {
  chief_complaint: "主訴",
  cross_sectional: "横断面の症候",
  longitudinal: "縦断経過",
  physical_medication: "身体・処方",
  life_environment: "生活環境",
};

/** 第 1〜5 層（基準軸はレンズではなく、常に先頭に置く別の枠）。 */
export const LENS_LAYERS = FORMULATION_LAYERS.filter(
  (layer): layer is Exclude<FormulationLayer, "baseline_clinical"> => layer !== "baseline_clinical",
);
export type LensLayer = (typeof LENS_LAYERS)[number];

export const LAYER_LABELS: Readonly<Record<FormulationLayer, { readonly short: string; readonly name: string }>> = {
  baseline_clinical: { short: "基準軸", name: "症候・経過・鑑別・安全" },
  L1_body_pharma: { short: "第1層", name: "身体・生理・エネルギー基盤" },
  L2_learning_cognition: { short: "第2層", name: "学習・情報処理・行動維持" },
  L3_decision_friction: { short: "第3層", name: "意思決定・動機・摩擦コスト" },
  L4_relation_psychodynamic: { short: "第4層", name: "関係・発達・力動" },
  L5_evolution_ecology: { short: "第5層", name: "進化・環境・社会構造" },
};

/** 証拠水準 4 バッジの表示（第 3.1 節）。色だけに頼らず、記号と言葉でも区別する。 */
export const EVIDENCE_LABELS: Readonly<
  Record<(typeof EVIDENCE_LEVELS)[number], { readonly badge: string; readonly name: string; readonly rule: string }>
> = {
  L1_GUIDELINE_RCT: {
    badge: "L1",
    name: "臨床ガイドライン・RCT",
    rule: "対象・病相・比較・期間・国内承認の範囲を確かめて読む。群平均から個別の処方を決めない。",
  },
  L2_OBSERVATIONAL_BASIC: {
    badge: "L2",
    name: "基礎・観察研究",
    rule: "関連から、因果や個別の介入効果へ広げて読まない。",
  },
  L3_WORKING_HYPOTHESIS: {
    badge: "L3",
    name: "臨床作業仮説",
    rule: "検証できる作業モデル。競合する代替仮説と、外れたときに見える所見を必ず並べて読む。",
  },
  L4_INTERPRETIVE_FRAME: {
    badge: "L4",
    name: "解釈枠・視座",
    rule: "見立ての盲点を開く思考枠。直接の実証や診断の根拠としては使わない。",
  },
};

/** 多視点カンファレンスの 4 つの視点（第 4.2 節の例をそのまま固定）。 */
export const CONFERENCE_PERSPECTIVES = ["symptom_pharma", "behavior_economics", "dynamic_development", "evolution_health"] as const;
export type ConferencePerspective = (typeof CONFERENCE_PERSPECTIVES)[number];
export const PERSPECTIVE_LABELS: Readonly<Record<ConferencePerspective, string>> = {
  symptom_pharma: "症候・薬理",
  behavior_economics: "ABA・行動経済学",
  dynamic_development: "力動・発達",
  evolution_health: "進化・健康科学",
};

/** 論点の種類（第 4.2 節 ①〜③）。学習者は選ぶだけで、自由記述はしない。 */
export const TOPIC_KINDS = ["debate", "deepen", "translate"] as const;
export type TopicKind = (typeof TOPIC_KINDS)[number];
export const TOPIC_KIND_LABELS: Readonly<Record<TopicKind, string>> = {
  debate: "視点を並べて議論する",
  deepen: "疑問を深掘りする",
  translate: "別の学問の言葉へ言い換える",
};

/** 動的図解 5 本（第 5.2 節）。 */
export const ANIMATION_IDS = [
  "anim-avoidance-loop",
  "anim-friction-energy",
  "anim-smoke-detector",
  "anim-med-vs-function",
  "anim-defense-projection",
] as const;
export type AnimationId = (typeof ANIMATION_IDS)[number];

/**
 * 根拠台帳の出典の種類。L1 のレンズは、ガイドライン・系統的レビュー・RCT のどれかを出典に含める。
 * review は総説・合意声明（系統的レビューではないもの）。
 */
export const SOURCE_KINDS = [
  "guideline",
  "systematic_review",
  "rct",
  "review",
  "observational",
  "experimental",
  "theory",
  "textbook",
  "classification",
  "regulation",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export const L1_SOURCE_KINDS: readonly SourceKind[] = ["guideline", "systematic_review", "rct"];

// ------------------------------------------------------------------ ID の形
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;
const VERSION = /^\d+\.\d+\.\d+$/u;
export const FACT_ID_PATTERN = /^F\d{2}$/u;
const prefixed = (prefix: string): RegExp => new RegExp(`^${prefix}-[a-z0-9]+(?:-[a-z0-9]+)*$`, "u");
export const LENS_ID_PATTERN = prefixed("lens");
export const TOPIC_ID_PATTERN = prefixed("topic");
export const SOURCE_ID_PATTERN = prefixed("src");
export const CHECK_OPTION_ID_PATTERN = prefixed("check");

const factId = string({ pattern: FACT_ID_PATTERN, patternHint: "F と 2 桁の数字（例: F01）" });
const sourceId = string({ pattern: SOURCE_ID_PATTERN, patternHint: "src- で始まる小文字英数字とハイフン（例: src-nice-ng222）" });
const isoDate = string({ pattern: ISO_DATE, patternHint: "年-月-日（例: 2026-12-03）" });
const text = string();
const evidenceLevel = oneOf(EVIDENCE_LEVELS);

/** 医学レビュー・読者観察の状態。APPROVED・OBSERVED には、いつ・誰が（役割）の記録が要る（contentCheck の C10）。 */
const reviewStatusSchema = object({
  medicalReview: oneOf(["NOT_RUN", "IN_REVIEW", "APPROVED"]),
  readerCheck: oneOf(["NOT_RUN", "OBSERVED"]),
  medicalReviewRecord: optional(object({ reviewedOn: isoDate, reviewerRole: text })),
  readerCheckRecord: optional(object({ observedOn: isoDate, participants: text })),
});
export type ContentReviewStatus = Infer<typeof reviewStatusSchema>;

// ------------------------------------------------------------------ 症例
const factSchema = object({ id: factId, section: oneOf(FACT_SECTIONS), text });
export type CaseFact = Infer<typeof factSchema>;

/** 基準軸の 1 項目。observed は症例の事実に書かれていること、to_confirm はまだ確かめていない（次に確かめる）こと。 */
const baselineItemSchema = object({
  item: text,
  status: oneOf(["observed", "to_confirm"]),
  factIds: array(factId, { unique: true }),
});
export type BaselineItem = Infer<typeof baselineItemSchema>;

const baselineSchema = object({
  /** この症例で、基準軸が何を第 1〜5 層の解釈より優先させるか（Clinical Priority Rule） */
  priorityNote: text,
  /** 基準軸の記述が依拠する指針・診断分類（根拠台帳の ID） */
  sourceIds: array(sourceId, { min: 1, unique: true }),
  /** 症候・精神病理（横断面の要点） */
  symptoms: array(baselineItemSchema, { min: 1 }),
  /** 縦断経過・病相・重症度 */
  course: array(baselineItemSchema, { min: 1 }),
  /** 医学的鑑別（器質・身体・物質・他の精神疾患） */
  differentials: array(baselineItemSchema, { min: 2 }),
  /** 安全確保（自傷他害・虐待・威圧・身体衰弱など） */
  safety: array(baselineItemSchema, { min: 1 }),
});
export type Baseline = Infer<typeof baselineSchema>;

/** 1 枚のレンズカード。types.ts の LensCard（必須 5 項目）に、ID・次の一問・競合仮説・関連する図解を足したもの。 */
const lensSchema = object({
  id: string({ pattern: LENS_ID_PATTERN, patternHint: "lens- で始まる小文字英数字とハイフン" }),
  layer: oneOf(LENS_LAYERS),
  discipline: text,
  evidenceLevel,
  /** ① このレンズで見えること */
  summary: text,
  /** ② 証拠水準と出典 */
  sourceIds: array(sourceId, { min: 1, unique: true }),
  /** ③ 根拠となる症例事実 */
  groundedFactIds: array(factId, { min: 1, unique: true }),
  /** ④ 反証条件 */
  falsificationCheck: text,
  /** ④ 次の一問 */
  nextQuestion: text,
  /** ⑤ このレンズだけで決めつけてはいけないこと */
  doNotOverclaim: text,
  /** L3・L4 で必須の、競合する代替仮説 */
  competingHypothesis: optional(text),
  animationIds: optional(array(oneOf(ANIMATION_IDS), { min: 1, unique: true })),
  /**
   * この症例には当てはめない例として、比べるために置く図解（例：危険が現にある C-10 での「煙探知器の原理」）。
   * 画面では入口に「この症例には当てはめない例として」と書き、開いた図の中にも同じ注記を出す。
   */
  contrastAnimationIds: optional(array(oneOf(ANIMATION_IDS), { min: 1, unique: true })),
});
export type CaseLens = Infer<typeof lensSchema>;

/** 固定ディベートと AI 出力で共通の、1 つの発言の形（第 4.2 節の構造化スキーマ）。 */
export const debateTurnSchema = object({
  perspective: oneOf(CONFERENCE_PERSPECTIVES),
  statement: string({ maxLength: 400 }),
  factIds: array(factId, { min: 1, max: 8, unique: true }),
  evidenceLevel,
  falsificationCheck: string({ maxLength: 240 }),
});
export type DebateTurn = Infer<typeof debateTurnSchema>;

const topicSchema = object({
  id: string({ pattern: TOPIC_ID_PATTERN, patternHint: "topic- で始まる小文字英数字とハイフン" }),
  kind: oneOf(TOPIC_KINDS),
  question: string({ maxLength: 120 }),
  fixedDebate: object({
    turns: array(debateTurnSchema, { min: 3, max: 6 }),
    /** 視点どうしの対立点 */
    tensions: array(text, { min: 1 }),
    /** 反証のために次に確かめる問い */
    nextQuestions: array(text, { min: 1 }),
  }),
});
export type ConferenceTopic = Infer<typeof topicSchema>;

/** 構造化介入マップの 1 行（第 4.3 節）。caseId は読み込み時に症例から補う。 */
const interventionRowSchema = object({
  layer: oneOf(FORMULATION_LAYERS),
  priority: number({ integer: true, min: 1, max: 9 }),
  ruleOutFirst: array(text, { min: 1 }),
  patientModuleIds: array(text, { unique: true }),
  sisterAppIds: array(text, { unique: true }),
  reviseWhen: text,
});
export type CaseInterventionRow = Infer<typeof interventionRowSchema>;

const checkOptionSchema = object({
  id: string({ pattern: CHECK_OPTION_ID_PATTERN, patternHint: "check- で始まる小文字英数字とハイフン" }),
  label: string({ maxLength: 60 }),
});
export type CheckOption = Infer<typeof checkOptionSchema>;

export const caseSchema = object({
  id: oneOf(SYNTHETIC_CASE_IDS),
  version: string({ pattern: VERSION, patternHint: "数字.数字.数字（例: 0.1.0）" }),
  batch: oneOf(["V1a", "V1b"]),
  /** 完全合成症例であることを示す固定値（第 1.3 節） */
  synthetic: literal(true),
  clinicalLevel: text,
  workingTitle: text,
  baselineFocus: text,
  keyLayers: array(oneOf(FORMULATION_LAYERS), { min: 1, unique: true }),
  /** 安全・基準軸を最優先する症例（C-03・C-06・C-10）なら true */
  safetyFirst: boolean(),
  facts: array(factSchema, { min: 6 }),
  baseline: baselineSchema,
  lenses: array(lensSchema, { min: 5 }),
  /** この症例で、してはいけない解釈の飛躍（AI への参照文脈にも入れる） */
  forbiddenLeaps: array(text, { min: 1 }),
  /** 任意セルフチェックの選択肢。正解の印は持たない（採点しない）。 */
  selfCheck: object({ ruleOutOptions: array(checkOptionSchema, { min: 4, max: 10 }) }),
  conference: object({ topics: array(topicSchema, { min: 2, max: 4 }) }),
  interventionMap: array(interventionRowSchema, { min: 3 }),
  reviewStatus: reviewStatusSchema,
});
export type SyntheticCase = Infer<typeof caseSchema>;

// ------------------------------------------------------------------ 根拠台帳
const sourceSchema = object({
  id: sourceId,
  kind: oneOf(SOURCE_KINDS),
  title: text,
  authors: optional(text),
  publisher: text,
  year: number({ integer: true, min: 1900, max: 2100 }),
  url: string({ pattern: /^https:\/\/[^\s]+$/u, patternHint: "https:// で始まる URL" }),
  /** 書誌情報を公開ページで確かめた日 */
  checkedOn: isoDate,
  /** 何を確かめたか（例: 「書誌情報と公開要旨を照合」）。本文を精読していなければ、そう書く。 */
  checkScope: text,
});
export type EvidenceSource = Infer<typeof sourceSchema>;

export const sourceFileSchema = object({
  version: string({ pattern: VERSION, patternHint: "数字.数字.数字" }),
  description: optional(text),
  sources: array(sourceSchema, { min: 1 }),
});
export type EvidenceSourceFile = Infer<typeof sourceFileSchema>;

// ------------------------------------------------------------------ 動的図解
const animationParamSchema = object({
  id: string({ pattern: /^[a-z]+(?:-[a-z]+)*$/u, patternHint: "小文字英字とハイフン" }),
  label: text,
  min: number(),
  max: number(),
  step: number({ min: 0 }),
  default: number(),
  lowLabel: text,
  highLabel: text,
});
export type AnimationParam = Infer<typeof animationParamSchema>;

const animationSchema = object({
  id: oneOf(ANIMATION_IDS),
  title: text,
  disciplines: array(text, { min: 1 }),
  evidenceLevel,
  sourceIds: array(sourceId, { min: 1, unique: true }),
  /** 再生したときの長さ（第 5.2 節: 15〜30 秒） */
  durationSeconds: number({ integer: true, min: 15, max: 30 }),
  params: array(animationParamSchema, { min: 1, max: 2 }),
  /** 段階表示の各段（静止ステップ図にもそのまま使う） */
  steps: array(text, { min: 3, max: 8 }),
  /** 「説明用の模式図で、実データや個人の予測ではない」ことの注記 */
  modelNotice: text,
  doNotOverclaim: text,
  reviewStatus: reviewStatusSchema,
});
export type AnimationDefinition = Infer<typeof animationSchema>;

export const animationFileSchema = object({
  version: string({ pattern: VERSION, patternHint: "数字.数字.数字" }),
  description: optional(text),
  animations: array(animationSchema, { min: 1 }),
});
export type AnimationFile = Infer<typeof animationFileSchema>;
