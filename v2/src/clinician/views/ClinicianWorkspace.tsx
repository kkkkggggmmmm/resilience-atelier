/**
 * 医療者・支援者向けのメインワークスペース（V1 全 10 症例カタログ ↔ 個別症例の学習フロー）。
 * - V1a（C-01〜C-05）・V1b（C-06〜C-10）の全 10 症例を開いて学べる。
 * - すべて完全合成症例で、医学レビュー・読者観察が未実施であることを各症例に明示する。
 */
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { V1_CASES, V1A_CASES, V1B_CASES } from "../clinicianData.ts";
import { LAYER_LABELS } from "../model/caseTypes.ts";
import type { SyntheticCaseId } from "../model/types.ts";
import { CaseStudyView } from "./CaseStudyView.tsx";

type CaseFilter = "all" | "V1a" | "V1b" | "safety_first";

export interface ClinicianWorkspaceProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly conferenceEndpoint?: string | undefined;
  readonly conferenceFetchImpl?: FetchLike;
  readonly footer?: ReactNode;
}

const SAFETY_FIRST_COUNT = V1_CASES.filter((item) => item.safetyFirst).length;

const FILTER_OPTIONS: readonly { readonly id: CaseFilter; readonly label: string }[] = [
  { id: "all", label: `すべて（${String(V1_CASES.length)}）` },
  { id: "V1a", label: `V1a（${String(V1A_CASES.length)}）` },
  { id: "V1b", label: `V1b（${String(V1B_CASES.length)}）` },
  { id: "safety_first", label: `安全・基準軸最優先（${String(SAFETY_FIRST_COUNT)}）` },
];

export function ClinicianWorkspace({ headingRef, conferenceEndpoint, conferenceFetchImpl, footer }: ClinicianWorkspaceProps) {
  const titleId = useId();
  const catalogId = useId();
  const [selectedCaseId, setSelectedCaseId] = useState<SyntheticCaseId | undefined>(undefined);
  const [filter, setFilter] = useState<CaseFilter>("all");
  const localHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusReturnPending = useRef(false);

  useEffect(() => {
    if (!focusReturnPending.current) {
      return;
    }
    focusReturnPending.current = false;
    const scroller = document.scrollingElement ?? document.documentElement;
    scroller.scrollTop = 0;
    localHeadingRef.current?.focus({ preventScroll: true });
  }, [selectedCaseId]);

  const assignHeadingRef = (node: HTMLHeadingElement | null): void => {
    localHeadingRef.current = node;
    if (typeof headingRef === "function") {
      headingRef(node);
    } else if (headingRef !== null) {
      headingRef.current = node;
    }
  };

  const activeCase = selectedCaseId === undefined ? undefined : V1_CASES.find((item) => item.id === selectedCaseId);

  if (activeCase !== undefined) {
    return (
      <CaseStudyView
        key={activeCase.id}
        syntheticCase={activeCase}
        headingRef={assignHeadingRef}
        onBackToList={() => {
          focusReturnPending.current = true;
          setSelectedCaseId(undefined);
        }}
        conferenceEndpoint={conferenceEndpoint}
        {...(conferenceFetchImpl === undefined ? {} : { conferenceFetchImpl })}
      />
    );
  }

  const visibleCases = V1_CASES.filter((item) => {
    if (filter === "V1a" || filter === "V1b") {
      return item.batch === filter;
    }
    if (filter === "safety_first") {
      return item.safetyFirst;
    }
    return true;
  });

  return (
    <section className="page clinician-catalog" aria-labelledby={titleId}>
      <div className="page-head">
        <h1 id={titleId} ref={assignHeadingRef} tabIndex={-1}>
          医療者・支援者向け<span className="status-chip">V1 β 準備版</span>
        </h1>
        <p className="lead">
          精神科の基準軸（症候・経過・鑑別・安全）を最優先に置きつつ、5 層の多学問レンズを重ねて見立てを鍛える教材です。すべて完全な合成症例で、実在の患者の記録は扱いません。
        </p>
      </div>

      <section aria-labelledby={catalogId} className="catalog-section">
        <div className="section-head">
          <h2 id={catalogId}>V1 代表 10 症例（学習可能）</h2>
          <p className="catalog-note">
            全 10 症例とも独立精神科専門医による医学レビューおよび読者観察は未実施（NOT_RUN）です。
          </p>
        </div>

        <div className="case-filter-bar" role="group" aria-label="症例の絞り込み">
          {FILTER_OPTIONS.map((option) => {
            const active = filter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                className={active ? "case-filter-btn is-active" : "case-filter-btn"}
                aria-pressed={active}
                onClick={() => {
                  setFilter(option.id);
                }}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        <ul className="case-card-list">
          {visibleCases.map((item) => (
            <li key={item.id} className={item.safetyFirst ? "case-card case-card--safety" : "case-card"}>
              <button
                type="button"
                className="case-card__button"
                onClick={() => {
                  focusReturnPending.current = true;
                  setSelectedCaseId(item.id);
                }}
              >
                <span className="case-card__meta">
                  <span className="case-id-badge">{item.id}</span>
                  <span className="case-batch-badge">{item.batch}</span>
                  <span className="case-level-badge">{item.clinicalLevel}</span>
                  {item.safetyFirst ? <span className="safety-first-badge">安全・基準軸最優先</span> : null}
                  <span className="review-chip">医学レビュー未実施</span>
                </span>
                <span className="case-card__title">{item.workingTitle}</span>
                <span className="case-card__focus">基準軸の核心：{item.baselineFocus}</span>
                <span className="case-card__layers">
                  主要層：{item.keyLayers.map((layer) => LAYER_LABELS[layer].short).join("・")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {footer}
    </section>
  );
}
