/**
 * オントロジー読み込み確認用の最小プレースホルダ（Phase 1）。v2/data/shared/ の 3 ファイルをブラウザでも
 * validate:ontology と同じ検査にかけ、件数と違反数だけを、本文と混ざらない「開発用の確認」として小さく表示する。
 * 医学レビュー・読者確認が未実施であることも隠さない。
 */
import { useId } from "react";
import { IconCheck } from "./icons.tsx";
import { ONTOLOGY_REPORT } from "./ontologyData.ts";

export function OntologyStatus() {
  const titleId = useId();
  const { summary, issues } = ONTOLOGY_REPORT;
  const { tiers } = summary;
  return (
    <section className="dev-note" aria-labelledby={titleId}>
      <p className="dev-note__eyebrow">
        <IconCheck />
        開発用の確認
      </p>
      <h2 id={titleId}>共通オントロジーの読み込み</h2>
      <p>
        モジュール {summary.modules} 件（TIER_1 {tiers.TIER_1_SELF_SKILL}・TIER_2 {tiers.TIER_2_CONDITIONAL_SKILL}・TIER_3{" "}
        {tiers.TIER_3_CONSULT_SAFETY_ONLY}）、当事者の棚 {summary.shelves.covered}/{summary.shelves.total}、現行カード{" "}
        {summary.cards.covered}/{summary.cards.total}、姉妹アプリ {summary.sisterApps} 件。違反 {issues.length} 件。
      </p>
      <p>医学レビューと読者確認は、まだ行っていません（未実施 {summary.medicalReviewNotRun}/{summary.modules}）。</p>
    </section>
  );
}
