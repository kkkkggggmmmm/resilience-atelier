/**
 * 共通オントロジーの型契約: 医療者版・当事者版・姉妹アプリ群を、個人データを一切つながずに意味のレベルで結ぶ。
 * 出典: spec/SPEC-shared-ontology.md 第 2〜5 節。
 *
 * 選択肢は配列（`as const`）を正本にし、型と実行時の検査の両方に使う。
 */
import type { EvidenceLevel, FormulationLayer } from "../clinician/model/types.ts";

/** 当事者の表の棚（5 つの生活領域。第 2.1 節）。 */
export const PATIENT_SHELVES = [
  "body_foundation",
  "mind_space",
  "relation_boundary",
  "action_friction",
  "care_safety",
] as const;
export type PatientShelf = (typeof PATIENT_SHELVES)[number];

/** 当事者向けの棚の名前（第 2.1 節の仮称）。 */
export const PATIENT_SHELF_LABELS: Readonly<Record<PatientShelf, string>> = {
  body_foundation: "身体・睡眠・栄養の土台",
  mind_space: "思考・感情の余白",
  relation_boundary: "対人・境界",
  action_friction: "行動・習慣・摩擦デザイン",
  care_safety: "治療相談・安全計画",
};

/** 3 段階のリスク区分（第 3 節）。すべてのモジュールに必須。 */
export const RISK_TIERS = ["TIER_1_SELF_SKILL", "TIER_2_CONDITIONAL_SKILL", "TIER_3_CONSULT_SAFETY_ONLY"] as const;
export type RiskTier = (typeof RISK_TIERS)[number];

/** 設計正本 v1.3 の 8 つの生活テーマ。裏側の索引・検索タグとして継承する（第 2 節）。 */
export const LEGACY_LIFE_THEMES = [
  "body_capacity",
  "emotion_attention",
  "self_view",
  "relation_boundary",
  "joy_meaning",
  "environment_system",
  "avoidance_memory",
  "crisis_support",
] as const;
export type LegacyLifeTheme = (typeof LEGACY_LIFE_THEMES)[number];

/** 現行 0.4.0 の 12 行動カード ID（逆引き互換用）。 */
export const LEGACY_CARD_IDS = [
  "pause",
  "one-question",
  "describe",
  "ask-wish",
  "make-rest",
  "short-visit",
  "sound-seat",
  "ask-line",
  "company",
  "compare",
  "reschedule",
  "support",
] as const;
export type LegacyCardId = (typeof LEGACY_CARD_IDS)[number];

/**
 * 現行 0.4.0 の 4 教材 ID（逆引き互換用）。
 * 仕様の `SharedModule` には教材の欄がないため、`legacyMaterialIds` を任意項目として追加している（tasks/todo.md Task 4 の互換要件）。
 */
export const LEGACY_MATERIAL_IDS = ["facts", "fit", "cost", "medication"] as const;
export type LegacyMaterialId = (typeof LEGACY_MATERIAL_IDS)[number];

/** 初期レジストリに載る姉妹アプリ（第 5 節）。 */
export const KNOWN_SISTER_APP_IDS = ["mi-practice", "sleep-atelier"] as const;
export type KnownSisterAppId = (typeof KNOWN_SISTER_APP_IDS)[number];

export type SisterAppAudience = "clinician" | "patient" | "both";

/**
 * 姉妹アプリへのディープリンクで許すクエリは 2 つだけ: 固定値の `from=atelier` と、固定テーマ識別子の `topic`。
 * 利用者 ID・トークン・保存文・PersonalResource など個人に結びつく値は、どの形でも載せない（第 5 節）。
 */
export const SISTER_APP_REFERRER = "atelier";
export const SISTER_APP_QUERY_KEYS = ["from", "topic"] as const;

/** モジュールから姉妹アプリへのリンク（第 4.1 節）。 */
export interface SisterAppLink {
  appId: KnownSisterAppId | (string & Record<never, never>);
  displayName: string;
  targetAudience: SisterAppAudience;
  /** 固定テーマ識別子のみ（小文字英数字とハイフン）。個人パラメータは禁止。 */
  topicSlug: string;
  /** 未公開のアプリでは書かない（＝undefined）。リンクは無効にし、参照ラベルだけ表示する。 */
  launchUrl?: string;
  /** 例: "別の独立アプリを開きます。入力内容や個人記録は引き継がれません。" */
  boundaryNotice: string;
}

/** レジストリに登録された、姉妹アプリの固定テーマ。 */
export interface SisterAppTopic {
  topicSlug: string;
  label: string;
}

/** 姉妹アプリレジストリ（v2/data/shared/sister-apps.json）の 1 件。 */
export interface SisterAppRegistryEntry {
  appId: string;
  displayName: string;
  targetAudience: SisterAppAudience;
  description: string;
  boundaryNotice: string;
  /** 稼働中のアプリだけが持つ、リンク先の基準 URL。 */
  launchUrl?: string;
  topics: readonly SisterAppTopic[];
}

export interface SisterAppRegistry {
  version: string;
  apps: readonly SisterAppRegistryEntry[];
}

/** モジュールの医療者向け仕様（clinicianSpec）。 */
export interface ClinicianSpec {
  layers: readonly FormulationLayer[];
  disciplines: readonly string[];
  evidenceLevel: EvidenceLevel;
  sourceIds: readonly string[];
  mechanismSummary: string;
  falsificationCheck: string;
  /** 実施を避ける・基準軸を優先すべき条件 */
  contraindications: readonly string[];
}

interface PatientCopyCommon {
  /** 広告学・生活語に基づく 1 行見出し */
  headline: string;
  /** 任意の直感比喩（L3/L4 由来は断定表現禁止） */
  metaphor?: string;
  whenUseful: string;
  /** contraindications と整合させる必須欄 */
  whenNotToUse: string;
  /** 合わない時の代案（休む・頼る・見送る等） */
  alternatives: readonly string[];
  /** 手元に残せる／相談に使える短い一文 */
  oneLiners: readonly string[];
}

/** TIER_1・TIER_2 の当事者コピー。セルフ練習を許すかはモジュールごとに決める。 */
export interface SelfSkillPatientCopy extends PatientCopyCommon {
  allowSelfPractice: boolean;
}

/** TIER_3 の当事者コピー。セルフ練習は型の上でも許さない。 */
export interface ConsultSafetyPatientCopy extends PatientCopyCommon {
  allowSelfPractice: false;
}

export type PatientCopy = SelfSkillPatientCopy | ConsultSafetyPatientCopy;

/** 検証状態。仕様承認・技術テスト・医学レビュー・読者観察は別々に記録し、混同しない。 */
export interface ReviewStatus {
  medicalReview: "NOT_RUN" | "IN_REVIEW" | "APPROVED";
  readerCheck: "NOT_RUN" | "OBSERVED";
}

/** リスク区分によらず、すべてのモジュールが持つ項目。 */
export interface SharedModuleCommon {
  /** 安定した kebab-case の ID（例: "mod-pause-reply"） */
  id: string;
  version: string;
  patientShelf: PatientShelf;
  legacyThemes: readonly LegacyLifeTheme[];
  /** 現行 0.4.0 の 12 カード ID 互換 */
  legacyCardIds?: readonly LegacyCardId[];
  /** 現行 0.4.0 の 4 教材 ID 互換（仕様への追加項目。LEGACY_MATERIAL_IDS の注記を参照） */
  legacyMaterialIds?: readonly LegacyMaterialId[];
  clinicianSpec: ClinicianSpec;
  sisterApps: readonly SisterAppLink[];
  reviewStatus: ReviewStatus;
}

/** 日常セルフスキル（TIER_1）と、条件付きスキル（TIER_2）のモジュール。 */
export interface SelfSkillModule extends SharedModuleCommon {
  riskTier: "TIER_1_SELF_SKILL" | "TIER_2_CONDITIONAL_SKILL";
  patientCopy: SelfSkillPatientCopy;
}

/** 治療理解・相談準備・緊急支援のみを提供するモジュール（TIER_3）。 */
export interface ConsultSafetyModule extends SharedModuleCommon {
  riskTier: "TIER_3_CONSULT_SAFETY_ONLY";
  patientCopy: ConsultSafetyPatientCopy;
}

/**
 * 1 つのモジュール ID に、医療者向け仕様（clinicianSpec）と当事者向けコピー（patientCopy）を必ず対で持つ単一原本（第 4 節）。
 * riskTier で見分けられる判別共用体（discriminated union）にして、TIER_3 の allowSelfPractice を false に固定している。
 */
export type SharedModule = SelfSkillModule | ConsultSafetyModule;

/** 本人がもともと持っている暮らしの支えの種類。 */
export const PERSONAL_RESOURCE_KINDS = ["habit", "person", "place", "joy", "system"] as const;
export type PersonalResourceKind = (typeof PERSONAL_RESOURCE_KINDS)[number];

/** PersonalResource が持ってはいけない項目（監修済み教材と混同させないため）。 */
export const PERSONAL_RESOURCE_FORBIDDEN_KEYS = ["clinicianSpec", "evidenceLevel", "score"] as const;

/**
 * 本人がもともと持っている暮らしの支え（曲・ベンチ・人・制度・楽しみ等）。
 * 監修済み SharedModule とは別の型で、clinicianSpec・証拠水準・採点を持たない（型でも禁止）。
 * 端末ローカル専用で、医療者版・外部 AI・姉妹アプリへは一切送信しない。
 */
export interface PersonalResource {
  id: string;
  /** UI 上で「自分の工夫」と「アトリエの見本」を区別するための固定識別子 */
  origin: "personal_resource";
  kind: PersonalResourceKind;
  /** 例: "好きな曲の一番だけ聴く" / "駅裏の静かなベンチ" */
  title: string;
  /** いつ・どんな条件で助かるか */
  whenUseful: string;
  /** 使いにくい時の代わり（例: 音がつらい日は窓の外を見る） */
  fallbackAlternative?: string;
  updatedAt: number;
  clinicianSpec?: never;
  evidenceLevel?: never;
  score?: never;
}
