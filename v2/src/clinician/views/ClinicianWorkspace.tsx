/**
 * 医療者・支援者向けのメインワークスペース（V1 全 10 症例カタログ ↔ 個別症例の学習フロー）。
 * - すべて完全合成症例で、医学レビュー・読者観察の状態を各症例に明示する（札と件数は reviewStatus のデータから出す）。
 * - デスクトップ 2 列カタログ＋主要層フィルタ＋キーワード絞り込み＋ハッシュ履歴ルーティングに対応。
 */
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { V1_CASES, V1A_CASES, V1B_CASES } from "../clinicianData.ts";
import { LAYER_LABELS, LENS_LAYERS, type LensLayer } from "../model/caseTypes.ts";
import { medicalReviewLabel, reviewSummaryText } from "../model/reviewLabel.ts";
import type { SyntheticCaseId } from "../model/types.ts";
import { CaseStudyView, type StudyStep } from "./CaseStudyView.tsx";

type CaseFilter = "all" | "V1a" | "V1b" | "safety_first";

export interface ClinicianWorkspaceProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly themeControl?: ReactNode;
  readonly routeCaseId?: SyntheticCaseId;
  readonly routeStep?: StudyStep;
  readonly onRouteChange?: (caseId: SyntheticCaseId | undefined, step?: StudyStep) => void;
  readonly conferenceEndpoint?: string | undefined;
  readonly conferenceFetchImpl?: FetchLike;
  readonly footer?: ReactNode;
  /** 1 文字キーの近道の入／切（外枠が覚えて渡す）。省略時は症例画面の中だけで切り替える。 */
  readonly keyShortcutsEnabled?: boolean;
  readonly onKeyShortcutsChange?: (enabled: boolean) => void;
}

const SAFETY_FIRST_COUNT = V1_CASES.filter((item) => item.safetyFirst).length;
const REVIEW_SUMMARY = reviewSummaryText(V1_CASES.map((item) => item.reviewStatus));

const FILTER_OPTIONS: readonly { readonly id: CaseFilter; readonly label: string }[] = [
  { id: "all", label: `すべて（${String(V1_CASES.length)}）` },
  { id: "V1a", label: `V1a（${String(V1A_CASES.length)}）` },
  { id: "V1b", label: `V1b（${String(V1B_CASES.length)}）` },
  { id: "safety_first", label: `安全・基準軸最優先（${String(SAFETY_FIRST_COUNT)}）` },
];

/** 0 件のときに理由として並べる、絞り込みの短い名前（B-8）。 */
const FILTER_REASON_LABELS: Readonly<Record<Exclude<CaseFilter, "all">, string>> = {
  V1a: "V1a",
  V1b: "V1b",
  safety_first: "安全・基準軸最優先",
};

export function ClinicianWorkspace({
  headingRef,
  themeControl,
  routeCaseId,
  routeStep,
  onRouteChange,
  conferenceEndpoint,
  conferenceFetchImpl,
  footer,
  keyShortcutsEnabled,
  onKeyShortcutsChange,
}: ClinicianWorkspaceProps) {
  const titleId = useId();
  const catalogId = useId();
  const searchId = useId();
  const [selectedCaseId, setSelectedCaseId] = useState<SyntheticCaseId | undefined>(routeCaseId);
  const [activeStep, setActiveStep] = useState<StudyStep>(routeStep ?? "brief");
  const [filter, setFilter] = useState<CaseFilter>("all");
  const [layerFilter, setLayerFilter] = useState<LensLayer | "all">("all");
  const [keyword, setKeyword] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  // 外枠から入／切を受け取らないとき（部品だけで使うとき）は、症例を移っても設定が残るようにここで持つ
  const [localShortcuts, setLocalShortcuts] = useState(true);
  const localHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusReturnPending = useRef(false);

  // 外部ハッシュ・ブラウザ戻る操作と同期
  useEffect(() => {
    if (onRouteChange !== undefined && routeCaseId !== selectedCaseId) {
      setSelectedCaseId(routeCaseId);
    }
  }, [routeCaseId, selectedCaseId, onRouteChange]);

  useEffect(() => {
    if (onRouteChange !== undefined && routeStep !== undefined && routeStep !== activeStep) {
      setActiveStep(routeStep);
    }
  }, [routeStep, activeStep, onRouteChange]);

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

  const openCase = (caseId: SyntheticCaseId): void => {
    focusReturnPending.current = true;
    setSelectedCaseId(caseId);
    setActiveStep("brief");
    onRouteChange?.(caseId, "brief");
  };

  const closeCase = (): void => {
    focusReturnPending.current = true;
    setSelectedCaseId(undefined);
    setActiveStep("brief");
    onRouteChange?.(undefined, undefined);
  };

  const activeCase = selectedCaseId === undefined ? undefined : V1_CASES.find((item) => item.id === selectedCaseId);

  if (activeCase !== undefined) {
    return (
      <CaseStudyView
        key={activeCase.id}
        syntheticCase={activeCase}
        headingRef={assignHeadingRef}
        themeControl={themeControl}
        initialStep={activeStep}
        onStepChange={(nextStep) => {
          setActiveStep(nextStep);
          onRouteChange?.(activeCase.id, nextStep);
        }}
        onBackToList={closeCase}
        conferenceEndpoint={conferenceEndpoint}
        {...(conferenceFetchImpl === undefined ? {} : { conferenceFetchImpl })}
        keyShortcutsEnabled={keyShortcutsEnabled ?? localShortcuts}
        onKeyShortcutsChange={onKeyShortcutsChange ?? setLocalShortcuts}
      />
    );
  }

  const normalizedKw = keyword.trim().toLowerCase();
  const visibleCases = V1_CASES.filter((item) => {
    if (filter === "V1a" || filter === "V1b") {
      if (item.batch !== filter) return false;
    } else if (filter === "safety_first" && !item.safetyFirst) {
      return false;
    }
    if (layerFilter !== "all" && !item.keyLayers.includes(layerFilter)) {
      return false;
    }
    if (normalizedKw !== "") {
      const hay = `${item.id} ${item.workingTitle} ${item.baselineFocus} ${item.clinicalLevel}`.toLowerCase();
      if (!hay.includes(normalizedKw)) return false;
    }
    return true;
  });

  const activeConditions: string[] = [];
  if (filter !== "all") activeConditions.push(FILTER_REASON_LABELS[filter]);
  if (layerFilter !== "all") activeConditions.push(`主要層「${LAYER_LABELS[layerFilter].short}」`);
  if (normalizedKw !== "") activeConditions.push(`キーワード「${keyword.trim()}」`);
  const emptyReason =
    activeConditions.length > 0 ? `${activeConditions.join("・")}に当てはまる症例はありません。` : "症例はまだありません。";

  return (
    <section className="page clinician-catalog" aria-labelledby={titleId}>
      <div className="page-head">
        <div className="page-head__row">
          <h1 id={titleId} ref={assignHeadingRef} tabIndex={-1}>
            医療者・支援者向け<span className="status-chip">V1 β 準備版</span>
          </h1>
          {themeControl}
        </div>
        <p className="lead">
          精神科の基準軸（症候・経過・鑑別・安全）を最優先に置きつつ、5 層の多学問レンズを重ねて見立てを鍛える教材です。すべて完全な合成症例で、実在の患者の記録は扱いません。
        </p>
      </div>

      <section aria-labelledby={catalogId} className="catalog-section">
        <div className="section-head">
          <h2 id={catalogId}>V1 代表 10 症例（学習可能）</h2>
          <p className="catalog-note">{REVIEW_SUMMARY}</p>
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

        <div className="catalog-refine-bar">
          <div className="catalog-layer-pills" role="group" aria-label="主要層で絞り込み">
            <button
              type="button"
              className={layerFilter === "all" ? "case-filter-btn is-active" : "case-filter-btn"}
              aria-pressed={layerFilter === "all"}
              onClick={() => {
                setLayerFilter("all");
              }}
            >
              全層
            </button>
            {LENS_LAYERS.map((layer) => (
              <button
                key={layer}
                type="button"
                className={layerFilter === layer ? "case-filter-btn is-active" : "case-filter-btn"}
                aria-pressed={layerFilter === layer}
                onClick={() => {
                  setLayerFilter(layer);
                }}
              >
                {LAYER_LABELS[layer].short}
              </button>
            ))}
          </div>
          <div className="catalog-search">
            <label htmlFor={searchId} className="visually-hidden">
              症例キーワード検索
            </label>
            <input
              ref={searchInputRef}
              id={searchId}
              type="search"
              value={keyword}
              placeholder="キーワードで絞り込み（例：睡眠・双極・身体・薬）"
              onChange={(event) => {
                setKeyword(event.target.value);
              }}
            />
          </div>
        </div>

        {/* 件数の読み上げ（画面には出さない）。絞り込み・キーワードを変えるたびに、何件になったかを伝える。
            0 件の理由は、すぐ下の画面の文で 1 回だけ伝える */}
        <p className="visually-hidden" role="status">
          当てはまる症例は {visibleCases.length} 件です。
        </p>

        {visibleCases.length === 0 ? (
          <div className="catalog-empty">
            <p className="catalog-empty__reason">{emptyReason}</p>
            <div className="catalog-empty__actions">
              {normalizedKw !== "" ? (
                <button
                  type="button"
                  className="case-filter-btn"
                  onClick={() => {
                    setKeyword("");
                    searchInputRef.current?.focus();
                  }}
                >
                  キーワードを消す
                </button>
              ) : null}
              <button
                type="button"
                className="case-filter-btn"
                onClick={() => {
                  setFilter("all");
                  setLayerFilter("all");
                  setKeyword("");
                  searchInputRef.current?.focus();
                }}
              >
                絞り込みをすべて外す
              </button>
            </div>
          </div>
        ) : (
          <ul className="case-card-list case-card-list--grid">
            {visibleCases.map((item) => (
              <li key={item.id} className={item.safetyFirst ? "case-card case-card--safety" : "case-card"}>
                <button
                  type="button"
                  className="case-card__button"
                  onClick={() => {
                    openCase(item.id);
                  }}
                >
                  <span className="case-card__meta">
                    <span className="case-id-badge">{item.id}</span>
                    <span className="case-batch-badge">{item.batch}</span>
                    <span className="case-level-badge">{item.clinicalLevel}</span>
                    {item.safetyFirst ? <span className="safety-first-badge">安全・基準軸最優先</span> : null}
                    <span className="review-chip">{medicalReviewLabel(item.reviewStatus)}</span>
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
        )}
      </section>

      {footer}
    </section>
  );
}
