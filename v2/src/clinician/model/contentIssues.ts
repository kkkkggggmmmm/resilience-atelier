/**
 * validate:content（医療者版の内容検査）で見つかった問題の形。
 * どのルールに、どの症例（または出典・図解）の、どの項目が違反したかを、人間と CI の両方がすぐ読み取れるようにする。
 */

export const CONTENT_RULES = {
  SCHEMA: "形式: 必須項目・選択肢・ID の形と重複",
  C1_LENS_REQUIRED_FIVE: "C1: 全レンズに必須 5 項目（見えること・証拠水準と出典・根拠事実・反証と次の一問・決めつけない注意）",
  C2_FACT_GROUNDING: "C2: 引用できるのは、症例に書かれた事実 ID だけ",
  C3_SOURCE_LEDGER: "C3: 出典は根拠台帳に登録済み。L1 はガイドライン・系統的レビュー・RCT を含む",
  C4_EVIDENCE_LEVEL_RULES: "C4: L3・L4 は競合する代替仮説を併記する",
  C5_BASELINE_PRIORITY: "C5: 基準軸が第 1〜5 層に優先する（介入マップは基準軸から。安全最優先の症例は TIER_3 から）",
  C6_REFERENCE_INTEGRITY: "C6: 参照先（当事者モジュール・姉妹アプリ・図解）は登録済み",
  C7_NO_PRESCRIBING: "C7: 用量・薬の一般名・処方の指示を書かない（薬は種類名まで）",
  C8_NO_DIAGNOSTIC_CERTAINTY: "C8: 診断を確定・断定する書き方をしない",
  C9_ANIMATION: "C9: 図解は 1〜2 個の操作値・模式図の注記・静止ステップを持つ",
  C10_REVIEW_RECORD: "C10: 医学レビュー・読者観察は、実施の記録なしに済みにしない",
  COVERAGE: "網羅: V1a 5 症例・各症例 5 層・図解 5 本と参照・論点ごとの視点",
} as const;

export type ContentRuleId = keyof typeof CONTENT_RULES;

export interface ContentIssue {
  readonly rule: ContentRuleId;
  /** 違反した症例 ID・出典 ID・図解 ID・ファイル名など */
  readonly target: string;
  /** 違反した項目（例: "lenses[2].groundedFactIds[0]"） */
  readonly path: string;
  readonly message: string;
}

export const contentIssue = (rule: ContentRuleId, target: string, path: string, message: string): ContentIssue => ({
  rule,
  target,
  path,
  message,
});
