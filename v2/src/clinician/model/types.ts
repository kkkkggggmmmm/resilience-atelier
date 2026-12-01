/**
 * 医療者版「学際的『見立て』の OS」の型契約。
 * 出典: spec/SPEC-clinician-formulation-os.md 第 2〜3・4.3・5.1・6.3 節。
 *
 * 実行時の検査にも使えるよう、選択肢は配列（`as const`）を正本にして型をそこから作る。
 */

/** 証拠水準 4 段階（第 3.1 節）。L3・L4 は当事者コピーでの断定を禁じる水準。 */
export const EVIDENCE_LEVELS = [
  "L1_GUIDELINE_RCT",
  "L2_OBSERVATIONAL_BASIC",
  "L3_WORKING_HYPOTHESIS",
  "L4_INTERPRETIVE_FRAME",
] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

/** 基準軸（症候・経過・鑑別・安全）と 5 層の多学問フレーム（第 2.2 節）。基準軸は常に第 1〜5 層に優先する。 */
export const FORMULATION_LAYERS = [
  "baseline_clinical",
  "L1_body_pharma",
  "L2_learning_cognition",
  "L3_decision_friction",
  "L4_relation_psychodynamic",
  "L5_evolution_ecology",
] as const;
export type FormulationLayer = (typeof FORMULATION_LAYERS)[number];

/** 1 枚のレンズカード。全レンズ共通の必須 5 項目をすべて持つ（第 3.2 節・第 6.3 節）。 */
export interface LensCard {
  layer: FormulationLayer;
  /** 例: "精神薬理学", "行動経済学", "精神分析" */
  discipline: string;
  evidenceLevel: EvidenceLevel;
  /** このレンズで見えること */
  summary: string;
  /** 症例 JSON に明記された事実 ID のみ。未記載の事実を補完しない。 */
  groundedFactIds: readonly string[];
  /** 根拠台帳の ID */
  sourceIds: readonly string[];
  /** 反証条件と、次に確かめる一問 */
  falsificationCheck: string;
  /** このレンズだけで決めつけてはいけないこと */
  doNotOverclaim: string;
}

/** 代表 10 症例の ID（第 5.1 節。V1a: C-01〜C-05、V1b: C-06〜C-10）。 */
export const SYNTHETIC_CASE_IDS = ["C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10"] as const;
export type SyntheticCaseId = (typeof SYNTHETIC_CASE_IDS)[number];

/**
 * 安全・基準軸を最優先する症例（spec/SPEC-shared-ontology.md 第 4.2 節）。
 * C-03 精神病水準のうつ病、C-06 器質性・身体因性疾患、C-10 独立安全境界例。
 * これらの症例で第一優先に接続する当事者モジュールは TIER_3_CONSULT_SAFETY_ONLY でなければならない。
 */
export const SAFETY_FIRST_CASE_IDS = ["C-03", "C-06", "C-10"] as const satisfies readonly SyntheticCaseId[];

/** 症例カタログに載せる要約。完全合成症例のみを扱い、実患者情報は持たない（第 1.3 節）。 */
export interface SyntheticCaseSummary {
  id: SyntheticCaseId;
  batch: "V1a" | "V1b";
  /** 完全合成症例であることを示す固定値。 */
  synthetic: true;
  /** 臨床水準・領域（例: "神経症水準"） */
  clinicalLevel: string;
  /** 仮題（完全合成） */
  workingTitle: string;
  /** 基準軸の核心 */
  baselineFocus: string;
  /** 交差する主要レイヤー */
  keyLayers: readonly FormulationLayer[];
}

/**
 * 構造化介入マップの 1 行（第 4.3 節）。シミュレーションや予後予測は持たない。
 * `priority` は 1 が第一優先。
 */
export interface InterventionMapRow {
  caseId: SyntheticCaseId;
  layer: FormulationLayer;
  priority: number;
  /** ① まず除外・確認すべき医学事項 */
  ruleOutFirst: readonly string[];
  /** ② 対応する当事者版モジュールの ID（共通オントロジーの登録済み ID のみ） */
  patientModuleIds: readonly string[];
  /** ③ 実践トレーニングの姉妹アプリの appId（レジストリ登録済みのみ） */
  sisterAppIds: readonly string[];
  /** ④ 見立てを見直す観察条件 */
  reviseWhen: string;
}
