/**
 * 医療者・支援者向けのメインワークスペース（V1a 5 症例カタログ ↔ 個別症例の学習フロー）。
 * - V1a（C-01〜C-05）は開いて学べる。V1b（C-06〜C-10）は Phase 3 準備中として名前と水準だけを示す。
 * - すべて完全合成症例で、医学レビュー・読者観察が未実施であることを各症例に明示する。
 */
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { V1A_CASES, V1B_COMING_SOON } from "../clinicianData.ts";
import { LAYER_LABELS } from "../model/caseTypes.ts";
import type { SyntheticCaseId } from "../model/types.ts";
import { CaseStudyView } from "./CaseStudyView.tsx";

export interface ClinicianWorkspaceProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly conferenceEndpoint?: string | undefined;
  readonly conferenceFetchImpl?: FetchLike;
  readonly footer?: ReactNode;
}

export function ClinicianWorkspace({ headingRef, conferenceEndpoint, conferenceFetchImpl, footer }: ClinicianWorkspaceProps) {
  const titleId = useId();
  const v1aId = useId();
  const v1bId = useId();
  const [selectedCaseId, setSelectedCaseId] = useState<SyntheticCaseId | undefined>(undefined);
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

  const activeCase = selectedCaseId === undefined ? undefined : V1A_CASES.find((item) => item.id === selectedCaseId);

  if (activeCase !== undefined) {
    return (
      <CaseStudyView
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

  return (
    <section className="page clinician-catalog" aria-labelledby={titleId}>
      <div className="page-head">
        <h1 id={titleId} ref={assignHeadingRef} tabIndex={-1}>
          医療者・支援者向け<span className="status-chip">V1a α</span>
        </h1>
        <p className="lead">
          精神科の基準軸（症候・経過・鑑別・安全）を最優先に置きつつ、5 層の多学問レンズを重ねて見立てを鍛える教材です。すべて完全な合成症例で、実在の患者の記録は扱いません。
        </p>
      </div>

      <section aria-labelledby={v1aId} className="catalog-section">
        <div className="section-head">
          <h2 id={v1aId}>V1a 代表 5 症例（学習可能）</h2>
          <p className="catalog-note">
            全症例とも独立精神科専門医による医学レビューおよび読者観察は未実施（NOT_RUN）です。
          </p>
        </div>

        <ul className="case-card-list">
          {V1A_CASES.map((item) => (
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

      <section aria-labelledby={v1bId} className="catalog-section catalog-section--upcoming">
        <div className="section-head">
          <h2 id={v1bId}>V1b 5 症例（準備中・Phase 3 で追加）</h2>
        </div>
        <ul className="upcoming-case-list">
          {V1B_COMING_SOON.map((item) => (
            <li key={item.id} className="upcoming-case">
              <span className="upcoming-case__meta">
                <span className="case-id-badge">{item.id}</span>
                <span className="case-level-badge">{item.clinicalLevel}</span>
                <span className="status-chip">準備中</span>
              </span>
              <span className="upcoming-case__title">{item.workingTitle}</span>
            </li>
          ))}
        </ul>
      </section>

      {footer}
    </section>
  );
}
