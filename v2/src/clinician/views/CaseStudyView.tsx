/**
 * 1 症例の 5 段階学習フロー（spec/SPEC-clinician-formulation-os.md 第 4.1 節）。
 *   1. 症例ブリーフ（事実 ID 付き・5 区分）
 *   2. 任意セルフチェック（スキップ可・採点なし・最大 2 層選択・保存しない）
 *   3. マルチレンズ見立て（基準軸固定＋5 層俯瞰マップ＋5 層タブ＋2 層並列比較＋動的図解）
 *   4. 多視点カンファレンス（論点選択＋固定ディベート／検証ゲート付き AI）
 *   5. 構造化介入マップ（4 列＋モジュール詳細参照＋印刷）
 * - Step 間の往復でも選択層・2 層比較・カンファレンス論点と応答を保持し、
 *   2〜5 段から「事実一覧照合（F01〜F14）」（ショートカット F）と、1〜5／[／] のキーボード移動に対応。
 * - 1 文字キーの近道は「1 文字キーの近道を使う」で切れる（WCAG 2.1.4）。切っているときは案内も出さない。
 *   設定の保存は外枠（shell）が受け持ち、ここでは入／切だけを受け取る（医療者版はブラウザの保存領域に触れない）。
 * - ブリーフ（1 段）は事実の一覧そのものなので、照合欄も F も使わない（案内も出さない）。
 * - 見出し：症例名 h1 → 事実照合・基準軸・段階の見出しは h2。
 */
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import type { ConferenceResponse } from "../conference/client.ts";
import {
  FACT_SECTION_LABELS,
  FACT_SECTIONS,
  LAYER_LABELS,
  LENS_LAYERS,
  type LensLayer,
  type SyntheticCase,
} from "../model/caseTypes.ts";
import { medicalReviewLabel } from "../model/reviewLabel.ts";
import { BaselineCard } from "./BaselineCard.tsx";
import { ConferencePanel } from "./ConferencePanel.tsx";
import { InterventionMapView } from "./InterventionMapView.tsx";
import { LensWorkspace, type SelfCheckReflection } from "./LensWorkspace.tsx";

export type StudyStep = "brief" | "self-check" | "lenses" | "conference" | "intervention";

const STEPS: readonly { readonly id: StudyStep; readonly label: string; readonly heading: string }[] = [
  { id: "brief", label: "1. 症例ブリーフ", heading: "1. 症例ブリーフ" },
  { id: "self-check", label: "2. 任意セルフチェック", heading: "2. 任意セルフチェック（任意・採点なし）" },
  { id: "lenses", label: "3. マルチレンズ見立て", heading: "3. マルチレンズ見立て" },
  { id: "conference", label: "4. 多視点カンファレンス", heading: "4. 多視点カンファレンス" },
  { id: "intervention", label: "5. 構造化介入マップ", heading: "5. 構造化介入マップ" },
];

const MAX_SELF_CHECK_LAYERS = 2;

export interface CaseStudyViewProps {
  readonly syntheticCase: SyntheticCase;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly themeControl?: ReactNode;
  readonly initialStep?: StudyStep;
  readonly onStepChange?: (step: StudyStep) => void;
  readonly onBackToList: () => void;
  readonly conferenceEndpoint?: string | undefined;
  readonly conferenceFetchImpl?: FetchLike;
  /** 1 文字キーの近道（1〜5・F・[ ]）を使うか。省略時は使う（この画面の中だけで切り替える）。 */
  readonly keyShortcutsEnabled?: boolean;
  readonly onKeyShortcutsChange?: (enabled: boolean) => void;
}

export function CaseStudyView({
  syntheticCase,
  headingRef,
  themeControl,
  initialStep = "brief",
  onStepChange,
  onBackToList,
  conferenceEndpoint,
  conferenceFetchImpl,
  keyShortcutsEnabled,
  onKeyShortcutsChange,
}: CaseStudyViewProps) {
  const titleId = useId();
  const [localShortcuts, setLocalShortcuts] = useState(true);
  const shortcutsOn = keyShortcutsEnabled ?? localShortcuts;
  const setShortcutsOn = (next: boolean): void => {
    if (onKeyShortcutsChange === undefined) {
      setLocalShortcuts(next);
    } else {
      onKeyShortcutsChange(next);
    }
  };
  const [step, setStep] = useState<StudyStep>(initialStep);
  const [selectedRuleOutIds, setSelectedRuleOutIds] = useState<readonly string[]>([]);
  const [selectedLayers, setSelectedLayers] = useState<readonly LensLayer[]>([]);

  // Step 3・4 の作業状態を保持（Step 往復で選択層・比較・AI 応答を失わない）
  const [activeLayer, setActiveLayer] = useState<LensLayer>(LENS_LAYERS[0] ?? "L1_body_pharma");
  const [compareLayer, setCompareLayer] = useState<LensLayer | "">("");
  const [selectedTopicId, setSelectedTopicId] = useState<string>(syntheticCase.conference.topics[0]?.id ?? "");
  const [conferenceResponses, setConferenceResponses] = useState<Readonly<Record<string, ConferenceResponse>>>({});

  // 全ステップ共通の「事実照合ドロワー（F01〜F14）」
  const [factDrawerOpen, setFactDrawerOpen] = useState(false);
  const [highlightedFactId, setHighlightedFactId] = useState<string | undefined>(undefined);

  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const stepFocusPending = useRef(false);

  useEffect(() => {
    if (initialStep !== step && onStepChange !== undefined) {
      setStep(initialStep);
    }
  }, [initialStep, step, onStepChange]);

  useEffect(() => {
    if (!stepFocusPending.current) {
      return;
    }
    stepFocusPending.current = false;
    stepHeadingRef.current?.focus();
  }, [step]);

  const goStep = (next: StudyStep): void => {
    if (next === step) {
      return;
    }
    stepFocusPending.current = true;
    setStep(next);
    onStepChange?.(next);
  };

  // 医療者向けキーボードショートカット（1〜5 でステップ移動、f で事実照合、[ / ] で前後移動）。切っているときは何もしない
  useEffect(() => {
    if (!shortcutsOn) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      const idx = STEPS.findIndex((item) => item.id === step);
      if (event.key >= "1" && event.key <= "5") {
        const chosen = STEPS[Number(event.key) - 1];
        if (chosen !== undefined) {
          goStep(chosen.id);
        }
      } else if ((event.key === "f" || event.key === "F") && step !== "brief") {
        // ブリーフでは照合欄を出さないので、見えないところで開閉の状態だけが変わらないようにする
        setFactDrawerOpen((prev) => !prev);
      } else if (event.key === "[" && idx > 0) {
        const prev = STEPS[idx - 1];
        if (prev !== undefined) {
          goStep(prev.id);
        }
      } else if (event.key === "]" && idx >= 0 && idx < STEPS.length - 1) {
        const next = STEPS[idx + 1];
        if (next !== undefined) {
          goStep(next.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  });

  const handleInspectFact = (factId: string): void => {
    setHighlightedFactId(factId);
  };

  const toggleRuleOut = (id: string): void => {
    setSelectedRuleOutIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleLayer = (layer: LensLayer): void => {
    setSelectedLayers((prev) => {
      if (prev.includes(layer)) {
        return prev.filter((item) => item !== layer);
      }
      if (prev.length >= MAX_SELF_CHECK_LAYERS) {
        return prev;
      }
      return [...prev, layer];
    });
  };

  const reflection: SelfCheckReflection = {
    selectedRuleOutLabels: syntheticCase.selfCheck.ruleOutOptions
      .filter((opt) => selectedRuleOutIds.includes(opt.id))
      .map((opt) => opt.label),
    selectedLayers,
  };

  const currentStepInfo = STEPS.find((item) => item.id === step) ?? STEPS[0];
  const showBaselineAside = step === "lenses" || step === "conference" || step === "intervention";

  return (
    <section className="case-study" aria-labelledby={titleId}>
      <div className="case-study__top">
        <div className="case-study__top-actions">
          <button type="button" className="back-list-btn" onClick={onBackToList}>
            症例一覧へ戻る
          </button>
          {step !== "brief" ? (
            <button
              type="button"
              className={factDrawerOpen ? "case-filter-btn is-active" : "case-filter-btn"}
              aria-expanded={factDrawerOpen}
              onClick={() => {
                setFactDrawerOpen((prev) => !prev);
              }}
            >
              {factDrawerOpen
                ? "事実照合を閉じる"
                : `事実一覧を照合（全 ${String(syntheticCase.facts.length)} 件${shortcutsOn ? "・F" : ""}）`}
            </button>
          ) : null}
          <label className="shortcut-toggle">
            <input
              type="checkbox"
              checked={shortcutsOn}
              onChange={(event) => {
                setShortcutsOn(event.target.checked);
              }}
            />
            <span>1 文字キーの近道を使う（1〜5・F・[ ]）</span>
          </label>
          {themeControl}
        </div>
        <div className="case-study__badges">
          <span className="case-id-badge">{syntheticCase.id}</span>
          <span className="case-level-badge">{syntheticCase.clinicalLevel}</span>
          {syntheticCase.safetyFirst ? <span className="safety-first-badge">安全・基準軸最優先</span> : null}
          <span className="review-chip">{medicalReviewLabel(syntheticCase.reviewStatus)}（完全合成症例）</span>
        </div>
        <h1 id={titleId} ref={headingRef} tabIndex={-1}>
          {syntheticCase.workingTitle}
        </h1>
        <p className="lead">基準軸の核心：{syntheticCase.baselineFocus}</p>
      </div>

      {factDrawerOpen && step !== "brief" ? (
        <section className="fact-drawer" aria-label="症例事実のクイック照合">
          <div className="fact-drawer__head">
            <h2>症例事実クイック照合（F01〜F{String(syntheticCase.facts.length).padStart(2, "0")}）</h2>
            <button
              type="button"
              className="matrix-action-btn"
              onClick={() => {
                setFactDrawerOpen(false);
              }}
            >
              閉じる
            </button>
          </div>
          {/* 一覧は高さを決めて中だけ動かす。キーボードでも動かせるよう、一覧そのものに Tab で移れるようにする */}
          <ul className="fact-list fact-list--drawer" tabIndex={0} aria-label="症例事実の一覧（上下の矢印キーで動かせます）">
            {syntheticCase.facts.map((fact) => (
              <li
                key={fact.id}
                className={highlightedFactId === fact.id ? "is-highlighted" : undefined}
              >
                <span className="fact-tag">{fact.id}</span>
                <span>
                  <strong>[{FACT_SECTION_LABELS[fact.section]}]</strong> {fact.text}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <nav className="step-nav" aria-label="学習の段階">
        <ol>
          {STEPS.map((item) => {
            const current = item.id === step;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={current ? "step-btn is-current" : "step-btn"}
                  aria-current={current ? "step" : undefined}
                  onClick={() => {
                    goStep(item.id);
                  }}
                >
                  {item.label}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className={showBaselineAside ? "case-layout case-layout--with-baseline" : "case-layout"}>
        {showBaselineAside ? (
          <aside className="case-layout__baseline" aria-label="基準軸の常時参照">
            <BaselineCard
              baseline={syntheticCase.baseline}
              facts={syntheticCase.facts}
              safetyFirst={syntheticCase.safetyFirst}
              onInspectFact={handleInspectFact}
            />
          </aside>
        ) : null}

        <div className="case-layout__content">
          <h2 ref={stepHeadingRef} tabIndex={-1} className="step-heading">
            {currentStepInfo?.heading}
          </h2>

          {step === "brief" ? (
            <div className="brief-view">
              <p className="brief-view__note">
                完全な合成症例です。各事実の ID（F01〜）は、後のレンズやカンファレンスでの根拠引用と対応しています。
                {shortcutsOn ? "キーボードの 1〜5 で段階を移動できます。" : null}
              </p>
              {FACT_SECTIONS.map((section) => {
                const sectionFacts = syntheticCase.facts.filter((fact) => fact.section === section);
                if (sectionFacts.length === 0) {
                  return null;
                }
                return (
                  <section className="fact-section" key={section}>
                    <h3>{FACT_SECTION_LABELS[section]}</h3>
                    <ul className="fact-list">
                      {sectionFacts.map((fact) => (
                        <li key={fact.id}>
                          <span className="fact-tag">{fact.id}</span>
                          <span>{fact.text}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
              <div className="step-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    goStep("self-check");
                  }}
                >
                  任意セルフチェックへ進む
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    goStep("lenses");
                  }}
                >
                  スキップして見立てへ進む
                </button>
              </div>
            </div>
          ) : null}

          {step === "self-check" ? (
            <div className="self-check-view">
              <p className="self-check-view__note">
                採点や正解判定はありません。選んだ内容は保存されず、画面を閉じると消えます。他レンズと自分の最初の見立てを見比べるための鏡として使えます（スキップ可）。
              </p>

              <fieldset className="check-fieldset">
                <legend>1. まず除外・確認したい項目（いくつでも）</legend>
                <div className="check-grid">
                  {syntheticCase.selfCheck.ruleOutOptions.map((option) => (
                    <label className="check-option" key={option.id}>
                      <input
                        type="checkbox"
                        checked={selectedRuleOutIds.includes(option.id)}
                        onChange={() => {
                          toggleRuleOut(option.id);
                        }}
                      />
                      <span>{option.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="check-fieldset">
                <legend>
                  2. 気になる維持層（最大 {MAX_SELF_CHECK_LAYERS} つ・いま {selectedLayers.length}/{MAX_SELF_CHECK_LAYERS}）
                </legend>
                <div className="check-grid">
                  {LENS_LAYERS.map((layer) => {
                    const checked = selectedLayers.includes(layer);
                    const disabled = !checked && selectedLayers.length >= MAX_SELF_CHECK_LAYERS;
                    const info = LAYER_LABELS[layer];
                    return (
                      <label className={disabled ? "check-option is-disabled" : "check-option"} key={layer}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => {
                            toggleLayer(layer);
                          }}
                        />
                        <span>
                          {info.short}：{info.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="step-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    goStep("lenses");
                  }}
                >
                  見立てワークスペースへ進む
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    goStep("brief");
                  }}
                >
                  症例ブリーフへ戻る
                </button>
              </div>
            </div>
          ) : null}

          {step === "lenses" ? (
            <>
              <LensWorkspace
                syntheticCase={syntheticCase}
                reflection={reflection}
                controlledActiveLayer={activeLayer}
                onActiveLayerChange={setActiveLayer}
                controlledCompareLayer={compareLayer}
                onCompareLayerChange={setCompareLayer}
                onInspectFact={handleInspectFact}
              />
              <div className="step-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    goStep("conference");
                  }}
                >
                  多視点カンファレンスへ進む
                </button>
              </div>
            </>
          ) : null}

          {step === "conference" ? (
            <>
              <ConferencePanel
                syntheticCase={syntheticCase}
                endpoint={conferenceEndpoint}
                {...(conferenceFetchImpl === undefined ? {} : { fetchImpl: conferenceFetchImpl })}
                controlledTopicId={selectedTopicId}
                onTopicIdChange={setSelectedTopicId}
                controlledResponses={conferenceResponses}
                onResponsesChange={setConferenceResponses}
                onInspectFact={handleInspectFact}
              />
              <div className="step-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    goStep("intervention");
                  }}
                >
                  構造化介入マップへ進む
                </button>
              </div>
            </>
          ) : null}

          {step === "intervention" ? (
            <>
              <InterventionMapView syntheticCase={syntheticCase} />
              <div className="step-actions">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    goStep("lenses");
                  }}
                >
                  マルチレンズ見立てへ戻る
                </button>
                <button type="button" className="secondary-btn" onClick={onBackToList}>
                  症例一覧へ戻る
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
