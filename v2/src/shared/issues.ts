/**
 * 検証で見つかった問題の形。どのルールに、どのモジュール ID（または症例 ID）の、どの項目が違反したかを
 * 人間と CI（自動検査）の両方がすぐ読み取れるようにする。
 */

/** ルール ID と、その平易な名前。R1〜R6 は spec/SPEC-shared-ontology.md 第 6.3 節の 6 つの自動違反検知ルール。 */
export const ONTOLOGY_RULES = {
  R1_TIER3_SELF_PRACTICE: "ルール1: TIER_3 はセルフ練習・実践アプリへの接続を持たない",
  R2_TIER2_SAFETY_COPY: "ルール2: TIER_2 は「合わない条件」と代案を必ず示す",
  R3_FORBIDDEN_ASSERTION: "ルール3: L3・L4・TIER_3 の当事者コピーに禁止断定表現を書かない",
  R4_SISTER_APP_LINK: "ルール4: 姉妹アプリへのリンクに許可外のパラメータや不正な URL を載せない",
  R5_REFERENCE_INTEGRITY: "ルール5: 参照先は登録済みで、安全最優先の症例は TIER_3 から始める",
  R6_PERSONAL_RESOURCE_BOUNDARY: "ルール6: PersonalResource を監修データや外部送信に混ぜない",
  SCHEMA: "形式: 必須項目・選択肢・ID の形",
  COVERAGE: "網羅: 既存 12 カード・8 生活テーマ・5 つの棚・3 区分・4 教材",
} as const;

export type OntologyRuleId = keyof typeof ONTOLOGY_RULES;

export interface OntologyIssue {
  readonly rule: OntologyRuleId;
  /** 違反したモジュール ID・症例 ID・禁止表現 ID など */
  readonly target: string;
  /** 違反した項目（例: "patientCopy.allowSelfPractice"） */
  readonly path: string;
  readonly message: string;
}

export const issue = (rule: OntologyRuleId, target: string, path: string, message: string): OntologyIssue => ({
  rule,
  target,
  path,
  message,
});
