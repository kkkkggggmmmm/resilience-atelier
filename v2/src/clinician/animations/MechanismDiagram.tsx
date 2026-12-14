/**
 * 動的メカニズム図解の共通コンポーネント（spec/SPEC-clinician-formulation-os.md 第 5.2 節）。
 * - mediaAdapter（prefers-reduced-motion）を必ず通す。動きを減らす設定および印刷では静止ステップ図を表示し、再生ボタンは出さない。
 * - 自動再生はしない。「段階を再生」で 15〜30 秒の段階表示を開始し、「停止」でいつでも止められる（WCAG 2.2.2）。
 * - 操作値（スライダー）は動きを伴わないため静止図でも利用でき、変化を SVG と読み上げ用文章の両方に反映する。
 * - 医学レビューの札は、図解の reviewStatus から出す（固定の文字にしない）。
 * - 見出しは h5（レンズカードの見出し h4 の中に置くため）。
 * - contrast のときは「この症例には当てはめない例」と図の頭に示す（C-10 の「煙探知器の原理」など）。
 */
import { useEffect, useId, useState } from "react";
import { detectReducedMotion, planPlayback, watchReducedMotion } from "../../adapters/mediaAdapter.ts";
import { EVIDENCE_LABELS, type AnimationDefinition } from "../model/caseTypes.ts";
import { medicalReviewLabel } from "../model/reviewLabel.ts";
import { describeAnimationState, DiagramSvg } from "./diagrams.tsx";

export interface MechanismDiagramProps {
  readonly definition: AnimationDefinition;
  /** テストやプレビュー用に動きを減らす設定を明示指定できる。省略時は mediaAdapter で検知。 */
  readonly reducedMotion?: boolean;
  /** この症例には当てはめない例として開くとき true（レンズの contrastAnimationIds から開いたとき）。 */
  readonly contrast?: boolean;
}

/** 当てはめない例として開いた図の頭に出す注記。 */
export const CONTRAST_DIAGRAM_NOTE = "この症例には当てはめない例として表示しています。比べて、なぜ当てはめないかを考えるための図です。";

const initialValues = (definition: AnimationDefinition): Record<string, number> =>
  Object.fromEntries(definition.params.map((param) => [param.id, param.default]));

export function MechanismDiagram({ definition, reducedMotion: reducedOverride, contrast = false }: MechanismDiagramProps) {
  const titleId = useId();
  const [detectedReduced, setDetectedReduced] = useState<boolean>(() =>
    reducedOverride === undefined ? detectReducedMotion() : reducedOverride,
  );
  const [values, setValues] = useState<Record<string, number>>(() => initialValues(definition));
  const [activeStep, setActiveStep] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (reducedOverride !== undefined) {
      setDetectedReduced(reducedOverride);
      return undefined;
    }
    return watchReducedMotion(setDetectedReduced);
  }, [reducedOverride]);

  const reducedMotion = reducedOverride ?? detectedReduced;
  const plan = planPlayback("animation", { reducedMotion });
  const staticMode = plan.showStill;

  useEffect(() => {
    if (staticMode && playing) {
      setPlaying(false);
    }
  }, [staticMode, playing]);

  useEffect(() => {
    if (playing && activeStep >= definition.steps.length - 1) {
      setPlaying(false);
    }
  }, [playing, activeStep, definition.steps.length]);

  useEffect(() => {
    if (!playing || staticMode) {
      return undefined;
    }
    const stepMs = Math.max(1000, Math.round((definition.durationSeconds * 1000) / definition.steps.length));
    const timer = setInterval(() => {
      setActiveStep((current) => Math.min(definition.steps.length - 1, current + 1));
    }, stepMs);
    return () => {
      clearInterval(timer);
    };
  }, [playing, staticMode, definition.durationSeconds, definition.steps.length]);

  const evidence = EVIDENCE_LABELS[definition.evidenceLevel];
  const narration = describeAnimationState(definition.id, values);
  const activeStepText = definition.steps[activeStep] ?? definition.steps[0] ?? "";

  return (
    <article className={contrast ? "diagram-card diagram-card--contrast" : "diagram-card"} aria-labelledby={titleId}>
      <header className="diagram-card__head">
        {contrast ? <p className="diagram-card__contrast">{CONTRAST_DIAGRAM_NOTE}</p> : null}
        <div className="diagram-card__badges">
          <span className={`evidence-badge evidence-badge--${definition.evidenceLevel}`}>
            <span className="evidence-badge__code">{evidence.badge}</span>
            <span>{evidence.name}</span>
          </span>
          <span className="review-chip">{medicalReviewLabel(definition.reviewStatus)}</span>
        </div>
        <h5 id={titleId}>{definition.title}</h5>
        <p className="diagram-card__disciplines">{definition.disciplines.join("・")}</p>
      </header>

      <p className="diagram-card__notice">{definition.modelNotice}</p>

      <div className="diagram-card__stage">
        <DiagramSvg id={definition.id} values={values} activeStep={activeStep} staticMode={staticMode} />
      </div>

      <p className="diagram-card__narration" aria-live="polite" data-testid={`anim-narration-${definition.id}`}>
        {narration}
      </p>

      <div className="diagram-controls">
        {definition.params.map((param) => {
          const current = values[param.id] ?? param.default;
          const sliderId = `${titleId}-${param.id}`;
          return (
            <div className="diagram-slider" key={param.id}>
              <div className="diagram-slider__head">
                <label htmlFor={sliderId}>{param.label}</label>
                <output className="diagram-slider__value" htmlFor={sliderId} aria-hidden="true">
                  {current}
                </output>
              </div>
              <input
                id={sliderId}
                type="range"
                min={param.min}
                max={param.max}
                step={param.step}
                value={current}
                aria-valuetext={`${String(current)}（${param.lowLabel}〜${param.highLabel}）`}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setValues((prev) => ({ ...prev, [param.id]: next }));
                }}
              />
              <div className="diagram-slider__ends" aria-hidden="true">
                <span>{param.lowLabel}</span>
                <span>{param.highLabel}</span>
              </div>
            </div>
          );
        })}
      </div>

      {staticMode ? (
        <div className="diagram-steps diagram-steps--static">
          <p className="diagram-steps__label">静止ステップ図（動きを減らす設定が有効なため、全段階を一覧で表示しています）</p>
          <ol className="diagram-steps__list" aria-label="静止ステップ図">
            {definition.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="diagram-steps">
          <div className="diagram-playback">
            {playing ? (
              <button
                type="button"
                className="diagram-btn"
                onClick={() => {
                  setPlaying(false);
                }}
              >
                停止
              </button>
            ) : (
              <button
                type="button"
                className="diagram-btn"
                onClick={() => {
                  setActiveStep(0);
                  setPlaying(true);
                }}
              >
                段階を再生（約 {definition.durationSeconds} 秒）
              </button>
            )}
            <div className="diagram-step-nav" role="group" aria-label="段階の移動">
              <button
                type="button"
                className="diagram-btn diagram-btn--secondary"
                disabled={activeStep === 0}
                onClick={() => {
                  setPlaying(false);
                  setActiveStep((current) => Math.max(0, current - 1));
                }}
              >
                前の段階
              </button>
              <button
                type="button"
                className="diagram-btn diagram-btn--secondary"
                disabled={activeStep >= definition.steps.length - 1}
                onClick={() => {
                  setPlaying(false);
                  setActiveStep((current) => Math.min(definition.steps.length - 1, current + 1));
                }}
              >
                次の段階
              </button>
            </div>
          </div>
          <p className="diagram-active-step" aria-live="polite" data-testid="anim-active-step">
            段階 {activeStep + 1}/{definition.steps.length}：{activeStepText}
          </p>
          <div className="diagram-step-dots" role="group" aria-label="段階を直接選ぶ">
            {definition.steps.map((step, index) => (
              <button
                key={step}
                type="button"
                className={index === activeStep ? "diagram-step-dot is-current" : "diagram-step-dot"}
                aria-pressed={index === activeStep}
                onClick={() => {
                  setPlaying(false);
                  setActiveStep(index);
                }}
              >
                段階 {index + 1}
              </button>
            ))}
          </div>
          <ol className="diagram-steps__list diagram-steps__list--print-all" aria-label="全段階の一覧">
            {definition.steps.map((step, index) => (
              <li key={step} className={index === activeStep ? "is-current" : undefined}>
                {step}
              </li>
            ))}
          </ol>
        </div>
      )}

      <p className="diagram-card__caution">
        <strong>決めつけない注意：</strong>
        {definition.doNotOverclaim}
      </p>
    </article>
  );
}
