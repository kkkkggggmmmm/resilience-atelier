/**
 * 基準軸カード（症候・経過・鑑別・安全）。
 * spec/SPEC-clinician-formulation-os.md 第 2.1 節（Clinical Priority Rule）:
 * 基準軸は常に第 1〜5 層の学際的解釈に優先する。狭い画面では先頭に置き、広い画面では左列に固定する。
 */
import { useId } from "react";
import { externalLinkProps } from "../../adapters/externalLinkAdapter.ts";
import { EVIDENCE_SOURCES_BY_ID } from "../clinicianData.ts";
import type { Baseline, BaselineItem, CaseFact } from "../model/caseTypes.ts";
import { FactTagButton } from "./FactTagButton.tsx";

export interface BaselineCardProps {
  readonly baseline: Baseline;
  readonly facts: readonly CaseFact[];
  readonly safetyFirst: boolean;
  readonly onInspectFact?: (factId: string) => void;
}

const GROUPS: readonly { readonly key: "symptoms" | "course" | "differentials" | "safety"; readonly label: string }[] = [
  { key: "symptoms", label: "症候・精神病理" },
  { key: "course", label: "縦断経過・病相" },
  { key: "differentials", label: "医学的鑑別" },
  { key: "safety", label: "安全確保" },
];

function BaselineGroupList({
  items,
  factMap,
  onInspectFact,
}: {
  readonly items: readonly BaselineItem[];
  readonly factMap: ReadonlyMap<string, CaseFact>;
  readonly onInspectFact?: (factId: string) => void;
}) {
  return (
    <ul className="baseline-list">
      {items.map((entry) => (
        <li key={entry.item} className="baseline-item">
          <span className={`status-pill status-pill--${entry.status}`}>
            {entry.status === "observed" ? "観察事実" : "次に確認"}
          </span>
          <span className="baseline-item__text">
            {entry.item}
            {entry.factIds.length > 0 ? (
              <span className="fact-tags" aria-label={`根拠事実 ${entry.factIds.join("、")}`}>
                {entry.factIds.map((id) => (
                  <FactTagButton
                    key={id}
                    factId={id}
                    fact={factMap.get(id)}
                    {...(onInspectFact === undefined ? {} : { onInspectFact })}
                  />
                ))}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function BaselineCard({ baseline, facts, safetyFirst, onInspectFact }: BaselineCardProps) {
  const titleId = useId();
  const factMap = new Map(facts.map((fact) => [fact.id, fact]));

  return (
    <section
      className={safetyFirst ? "baseline-card baseline-card--safety-first" : "baseline-card"}
      aria-labelledby={titleId}
    >
      <div className="baseline-card__head">
        <div className="baseline-card__badges">
          <span className="baseline-label">基準軸（最優先）</span>
          {safetyFirst ? <span className="safety-first-badge">安全・基準軸最優先</span> : null}
        </div>
        <h3 id={titleId}>基準軸：症候・経過・鑑別・安全</h3>
      </div>
      <div className="baseline-card__body">
        <p className="baseline-card__priority">{baseline.priorityNote}</p>
        {GROUPS.map((group) => (
          <div className="baseline-group" key={group.key}>
            <h4>{group.label}</h4>
            <BaselineGroupList
              items={baseline[group.key]}
              factMap={factMap}
              {...(onInspectFact === undefined ? {} : { onInspectFact })}
            />
          </div>
        ))}
        <details className="source-details">
          <summary>基準軸の参照指針・分類（{baseline.sourceIds.length} 件）</summary>
          <ul className="source-list">
            {baseline.sourceIds.map((id) => {
              const source = EVIDENCE_SOURCES_BY_ID.get(id);
              if (source === undefined) {
                return null;
              }
              return (
                <li key={id}>
                  <a {...externalLinkProps(source.url)}>
                    {source.title}（{source.publisher}, {source.year}）（外部サイト）
                  </a>
                  <p className="source-scope">{source.checkScope}（確認日: {source.checkedOn}）</p>
                </li>
              );
            })}
          </ul>
        </details>
      </div>
    </section>
  );
}
