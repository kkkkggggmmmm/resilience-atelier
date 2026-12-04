/**
 * 当事者向けの平易な仕組み図解カード（spec/SPEC-patient-skill-studio.md 第 4.1 節）。
 * - 医療者版の専門用語や L1〜L4 バッジを見せず、生活の言葉で力学を可視化する。
 * - mediaAdapter（prefers-reduced-motion）を通し、動きを減らす設定・印刷時は静止ステップ図を表示する。
 */
import { useEffect, useId, useState } from "react";
import { detectReducedMotion, planPlayback, watchReducedMotion } from "../../adapters/mediaAdapter.ts";
import type { PatientMechanismDiagram } from "../model/types.ts";

export interface PatientDiagramCardProps {
  readonly diagram: PatientMechanismDiagram;
  readonly reducedMotionOverride?: boolean;
}

function describePatientDiagram(diagram: PatientMechanismDiagram, values: Readonly<Record<string, number>>): string {
  if (diagram.id === "pat-anim-avoidance-loop") {
    const relief = values.relief ?? 4;
    const stepSize = values.stepSize ?? 2;
    return `避けた直後のほっとする感じ ${String(relief)}/5 に対し、次の一歩を ${String(stepSize)}/5 まで小さくすると、予想と実際を安全に比べやすくなります。`;
  }
  if (diagram.id === "pat-anim-energy-friction") {
    const energy = values.energy ?? 2;
    const friction = values.friction ?? 4;
    const balance = energy - friction;
    return balance < 0
      ? `いまの余力 ${String(energy)}/5 より始める負担 ${String(friction)}/5 が大きいため、先に休むか段取りを小さく組み替えるのが自然です。`
      : `いまの余力 ${String(energy)}/5 で始める負担 ${String(friction)}/5 をまかなえそうです。無理のない範囲で小さく試せます。`;
  }
  const sensitivity = values.sensitivity ?? 4;
  return `警報の鳴りやすさ ${String(sensitivity)}/5 のときは、頭の中で膨らんだ予想と「見えた事実」を 2 行に分けると落ち着きやすくなります（現実の危険は安全優先）。`;
}

function PatientDiagramSvg({
  diagram,
  values,
  activeStep,
}: {
  readonly diagram: PatientMechanismDiagram;
  readonly values: Readonly<Record<string, number>>;
  readonly activeStep: number;
}) {
  if (diagram.id === "pat-anim-energy-friction") {
    const energy = values.energy ?? 2;
    const friction = values.friction ?? 4;
    return (
      <svg className="patient-svg" viewBox="0 0 360 150" role="img" aria-label={diagram.title}>
        <rect x="12" y="14" width="336" height="122" rx="10" className="patient-svg__frame" />
        <text x="28" y="42" className="patient-svg__label">
          いまの体の余力（{energy}/5）
        </text>
        <rect x="28" y="50" width="304" height="18" rx="6" className="patient-svg__track" />
        <rect x="28" y="50" width={Math.round((energy / 5) * 304)} height="18" rx="6" className="patient-svg__bar-ok" />
        <text x="28" y="96" className="patient-svg__label">
          始めるまでの負担（{friction}/5）
        </text>
        <rect x="28" y="104" width="304" height="18" rx="6" className="patient-svg__track" />
        <rect x="28" y="104" width={Math.round((friction / 5) * 304)} height="18" rx="6" className="patient-svg__bar-load" />
      </svg>
    );
  }

  if (diagram.id === "pat-anim-avoidance-loop") {
    const relief = values.relief ?? 4;
    const stepSize = values.stepSize ?? 2;
    return (
      <svg className="patient-svg" viewBox="0 0 360 150" role="img" aria-label={diagram.title}>
        <rect x="12" y="14" width="336" height="122" rx="10" className="patient-svg__frame" />
        <rect
          x="24"
          y="34"
          width="94"
          height="46"
          rx="8"
          className={activeStep === 0 ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="71" y="61" textAnchor="middle" className="patient-svg__label">
          緊張が出る
        </text>
        <rect
          x="133"
          y="34"
          width="94"
          height="46"
          rx="8"
          className={activeStep === 1 ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="180" y="61" textAnchor="middle" className="patient-svg__label">
          安堵（{relief}/5）
        </text>
        <rect
          x="242"
          y="34"
          width="94"
          height="46"
          rx="8"
          className={activeStep >= 2 ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="289" y="61" textAnchor="middle" className="patient-svg__label">
          一歩（{stepSize}/5）
        </text>
        <text x="180" y="112" textAnchor="middle" className="patient-svg__caption">
          一歩を小さく分けると、安全に確かめやすくなります
        </text>
      </svg>
    );
  }

  const sensitivity = values.sensitivity ?? 4;
  return (
    <svg className="patient-svg" viewBox="0 0 360 150" role="img" aria-label={diagram.title}>
      <rect x="12" y="14" width="336" height="122" rx="10" className="patient-svg__frame" />
      <text x="28" y="44" className="patient-svg__label">
        警報の鳴りやすさ（{sensitivity}/5）
      </text>
      <rect x="28" y="54" width="304" height="18" rx="6" className="patient-svg__track" />
      <rect x="28" y="54" width={Math.round((sensitivity / 5) * 304)} height="18" rx="6" className="patient-svg__bar-load" />
      <rect
        x="28"
        y="90"
        width="142"
        height="34"
        rx="8"
        className={activeStep <= 1 ? "patient-svg__node is-active" : "patient-svg__node"}
      />
      <text x="99" y="111" textAnchor="middle" className="patient-svg__label">
        見えた事実
      </text>
      <rect
        x="190"
        y="90"
        width="142"
        height="34"
        rx="8"
        className={activeStep >= 2 ? "patient-svg__node is-active" : "patient-svg__node"}
      />
      <text x="261" y="111" textAnchor="middle" className="patient-svg__label">
        浮かんだ予想
      </text>
    </svg>
  );
}

export function PatientDiagramCard({ diagram, reducedMotionOverride }: PatientDiagramCardProps) {
  const titleId = useId();
  const [detectedReduced, setDetectedReduced] = useState<boolean>(() =>
    reducedMotionOverride === undefined ? detectReducedMotion() : reducedMotionOverride,
  );
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(diagram.params.map((param) => [param.id, param.default])),
  );
  const [activeStep, setActiveStep] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (reducedMotionOverride !== undefined) {
      setDetectedReduced(reducedMotionOverride);
      return undefined;
    }
    return watchReducedMotion(setDetectedReduced);
  }, [reducedMotionOverride]);

  const reducedMotion = reducedMotionOverride ?? detectedReduced;
  const staticMode = planPlayback("animation", { reducedMotion }).showStill;

  useEffect(() => {
    if (staticMode && playing) {
      setPlaying(false);
    }
  }, [staticMode, playing]);

  useEffect(() => {
    if (playing && activeStep >= diagram.steps.length - 1) {
      setPlaying(false);
    }
  }, [playing, activeStep, diagram.steps.length]);

  useEffect(() => {
    if (!playing || staticMode) {
      return undefined;
    }
    const stepMs = Math.max(1_000, Math.round((diagram.durationSeconds * 1_000) / diagram.steps.length));
    const timer = setInterval(() => {
      setActiveStep((current) => Math.min(diagram.steps.length - 1, current + 1));
    }, stepMs);
    return () => {
      clearInterval(timer);
    };
  }, [playing, staticMode, diagram.durationSeconds, diagram.steps.length]);

  return (
    <section className="media-card" aria-labelledby={titleId}>
      <div className="patient-card__head">
        <span className="patient-chip">仕組みアニメ（{diagram.durationSeconds} 秒）</span>
        <span className="patient-chip">医学レビュー未実施</span>
      </div>
      <h4 id={titleId}>{diagram.title}</h4>
      <p className="patient-note">{diagram.shortCopy}</p>

      <PatientDiagramSvg diagram={diagram} values={values} activeStep={activeStep} />
      <p className="media-card__narration" aria-live="polite">
        {describePatientDiagram(diagram, values)}
      </p>

      <div className="diagram-controls">
        {diagram.params.map((param) => {
          const current = values[param.id] ?? param.default;
          const sliderId = `${titleId}-${param.id}`;
          return (
            <div className="diagram-slider" key={param.id}>
              <div className="diagram-slider__head">
                <label htmlFor={sliderId}>{param.label}</label>
                <output htmlFor={sliderId} aria-hidden="true">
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
        <div className="media-static-steps">
          <p className="patient-note">動きを減らす設定のため、静止ステップ図で全段階を表示しています。</p>
          <ol className="patient-steps-list" aria-label="静止ステップ図">
            {diagram.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="media-interactive-steps">
          <div className="patient-btn-row">
            {playing ? (
              <button
                type="button"
                className="patient-btn"
                onClick={() => {
                  setPlaying(false);
                }}
              >
                停止
              </button>
            ) : (
              <button
                type="button"
                className="patient-btn patient-btn--primary"
                onClick={() => {
                  setActiveStep(0);
                  setPlaying(true);
                }}
              >
                段階を再生（約 {diagram.durationSeconds} 秒）
              </button>
            )}
            <button
              type="button"
              className="patient-btn"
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
              className="patient-btn"
              disabled={activeStep >= diagram.steps.length - 1}
              onClick={() => {
                setPlaying(false);
                setActiveStep((current) => Math.min(diagram.steps.length - 1, current + 1));
              }}
            >
              次の段階
            </button>
          </div>
          <p aria-live="polite" className="patient-active-step">
            段階 {activeStep + 1}/{diagram.steps.length}：{diagram.steps[activeStep] ?? ""}
          </p>
        </div>
      )}

      <p className="patient-note">{diagram.gentleNote}</p>
    </section>
  );
}
