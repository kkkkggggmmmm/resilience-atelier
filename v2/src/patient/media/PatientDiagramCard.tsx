/**
 * 当事者向けの平易な仕組み図解カード（spec/SPEC-patient-skill-studio.md 第 4.1 節）。
 * - 医療者版の専門用語や L1〜L4 バッジを見せず、生活の言葉で力学を可視化する。
 * - 3 本すべての SVG が全スライダー値および全段階（activeStep 0〜3）に幾何学的に応答する。
 * - 1 タップの生活プリセットと段階ジャンプを備え、prefers-reduced-motion／印刷時は静止ステップ図を表示する。
 */
import { useEffect, useId, useState } from "react";
import { detectReducedMotion, planPlayback, watchReducedMotion } from "../../adapters/mediaAdapter.ts";
import type { PatientMechanismDiagram } from "../model/types.ts";

export interface PatientDiagramCardProps {
  readonly diagram: PatientMechanismDiagram;
  readonly reducedMotionOverride?: boolean;
}

interface DiagramPreset {
  readonly label: string;
  readonly values: Readonly<Record<string, number>>;
}

const PRESETS_BY_DIAGRAM: Readonly<Record<PatientMechanismDiagram["id"], readonly DiagramPreset[]>> = {
  "pat-anim-energy-friction": [
    { label: "夕方ぐったり", values: { energy: 1, friction: 4 } },
    { label: "休みを先に組んだ日", values: { energy: 4, friction: 2 } },
  ],
  "pat-anim-avoidance-loop": [
    { label: "一歩を大きく構えた日", values: { relief: 5, stepSize: 5 } },
    { label: "5 分だけ試す日", values: { relief: 3, stepSize: 1 } },
  ],
  "pat-anim-alarm-lens": [
    { label: "疲れて敏感な夜", values: { sensitivity: 5 } },
    { label: "少し落ち着いている朝", values: { sensitivity: 2 } },
  ],
};

function describePatientDiagram(diagram: PatientMechanismDiagram, values: Readonly<Record<string, number>>): string {
  if (diagram.id === "pat-anim-avoidance-loop") {
    const relief = values["relief"] ?? 4;
    const stepSize = values["stepSize"] ?? 2;
    return `避けた直後のほっとする感じ ${String(relief)}/5 に対し、次の一歩を ${String(stepSize)}/5 まで小さくすると、予想と実際を安全に比べやすくなります。`;
  }
  if (diagram.id === "pat-anim-energy-friction") {
    const energy = values["energy"] ?? 2;
    const friction = values["friction"] ?? 4;
    const balance = energy - friction;
    return balance < 0
      ? `いまの余力 ${String(energy)}/5 より始める負担 ${String(friction)}/5 が大きいため、先に休むか段取りを小さく組み替えるのが自然です。`
      : `いまの余力 ${String(energy)}/5 で始める負担 ${String(friction)}/5 をまかなえそうです。無理のない範囲で小さく試せます。`;
  }
  const sensitivity = values["sensitivity"] ?? 4;
  return `警報の鳴りやすさ ${String(sensitivity)}/5 のときは、頭の中で膨らんだ予想と「見えた事実」を 2 行に分けると落ち着きやすくなります（現実の危険は安全優先）。`;
}

function PatientDiagramSvg({
  diagram,
  values,
  activeStep,
  staticMode,
}: {
  readonly diagram: PatientMechanismDiagram;
  readonly values: Readonly<Record<string, number>>;
  readonly activeStep: number;
  readonly staticMode: boolean;
}) {
  if (diagram.id === "pat-anim-energy-friction") {
    const energy = values["energy"] ?? 2;
    const friction = values["friction"] ?? 4;
    const energyW = Math.round((energy / 5) * 296);
    const frictionW = Math.round((friction / 5) * 296);
    const focusEnergy = !staticMode && activeStep === 0;
    const focusFriction = !staticMode && activeStep === 1;
    const focusAdjust = !staticMode && activeStep === 2;
    const focusConsult = !staticMode && activeStep >= 3;
    const markerX = 32 + Math.min(energyW, frictionW);

    return (
      <svg className="patient-svg" viewBox="0 0 360 190" role="img" aria-label={diagram.title}>
        <rect x="12" y="10" width="336" height="170" rx="10" className="patient-svg__frame" />
        <rect
          x="22"
          y="22"
          width="316"
          height="50"
          rx="8"
          className={focusEnergy ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="32" y="42" className="patient-svg__label">
          いまの体の余力（{energy}/5）
        </text>
        <rect x="32" y="48" width="296" height="16" rx="6" className="patient-svg__track" />
        <rect x="32" y="48" width={energyW} height="16" rx="6" className="patient-svg__bar-ok" />

        <rect
          x="22"
          y="80"
          width="316"
          height="50"
          rx="8"
          className={focusFriction ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="32" y="100" className="patient-svg__label">
          始めるまでの負担（{friction}/5）
        </text>
        <rect x="32" y="106" width="296" height="16" rx="6" className="patient-svg__track" />
        <rect x="32" y="106" width={frictionW} height="16" rx="6" className="patient-svg__bar-load" />

        {focusAdjust ? (
          <line x1={markerX} y1="22" x2={markerX} y2="132" stroke="var(--ai)" strokeWidth="2.5" strokeDasharray="5 3" />
        ) : null}

        <rect
          x="22"
          y="138"
          width="316"
          height="32"
          rx="8"
          className={focusAdjust || focusConsult ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="180" y="159" textAnchor="middle" className="patient-svg__label">
          {focusConsult
            ? "休んでも戻らないだるさは受診で相談"
            : focusAdjust
              ? "先に短い休み・量を小さく組み替える"
              : energy >= friction
                ? "余力の範囲で小さく試せそう"
                : "負担が上回る日は休む・減らすが自然"}
        </text>
      </svg>
    );
  }

  if (diagram.id === "pat-anim-avoidance-loop") {
    const relief = values["relief"] ?? 4;
    const stepSize = values["stepSize"] ?? 2;
    const loopStroke = 1.5 + relief * 0.4;
    const stepBarW = Math.round((stepSize / 5) * 90);
    return (
      <svg className="patient-svg" viewBox="0 0 360 196" role="img" aria-label={diagram.title}>
        <rect x="12" y="10" width="336" height="176" rx="10" className="patient-svg__frame" />

        <rect
          x="24"
          y="24"
          width="136"
          height="50"
          rx="8"
          className={!staticMode && activeStep === 0 ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="92" y="54" textAnchor="middle" className="patient-svg__label">
          1. 緊張が出る
        </text>

        <rect
          x="200"
          y="24"
          width="136"
          height="50"
          rx="8"
          className={!staticMode && activeStep === 1 ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="268" y="54" textAnchor="middle" className="patient-svg__label">
          2. ほっとする {relief}/5
        </text>

        <rect
          x="200"
          y="108"
          width="136"
          height="58"
          rx="8"
          className={!staticMode && activeStep === 2 ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="268" y="132" textAnchor="middle" className="patient-svg__label">
          3. 次が重く見える
        </text>
        <text x="268" y="154" textAnchor="middle" className="patient-svg__caption">
          予想がそのまま残る
        </text>

        <rect
          x="24"
          y="108"
          width="136"
          height="58"
          rx="8"
          className={!staticMode && activeStep >= 3 ? "patient-svg__node is-active" : "patient-svg__node"}
        />
        <text x="92" y="130" textAnchor="middle" className="patient-svg__label">
          4. 一歩 {stepSize}/5 に分ける
        </text>
        <rect x="47" y="142" width="90" height="12" rx="4" className="patient-svg__track" />
        <rect x="47" y="142" width={stepBarW} height="12" rx="4" className="patient-svg__bar-ok" />

        {/* ループ矢印（安堵の強さで線の太さが変化） */}
        <path d="M 162 49 L 194 49" stroke="var(--ink)" strokeWidth="2" />
        <polygon points="192,44 200,49 192,54" fill="var(--ink)" />
        <path d="M 268 74 L 268 102" stroke="var(--kohaku)" strokeWidth={loopStroke} />
        <polygon points="263,100 268,108 273,100" fill="var(--kohaku)" />
        <path d="M 198 137 L 166 137" stroke="var(--ai)" strokeWidth="2" strokeDasharray="4 3" />
        <polygon points="168,132 160,137 168,142" fill="var(--ai)" />
        <path d="M 92 106 L 92 80" stroke="var(--koke)" strokeWidth="2" />
        <polygon points="87,82 92,74 97,82" fill="var(--koke)" />
      </svg>
    );
  }

  const sensitivity = values["sensitivity"] ?? 4;
  const barW = Math.round((sensitivity / 5) * 296);
  const step0 = !staticMode && activeStep === 0;
  const step1 = !staticMode && activeStep === 1;
  const step2 = !staticMode && activeStep === 2;
  const step3 = !staticMode && activeStep >= 3;

  return (
    <svg className="patient-svg" viewBox="0 0 360 196" role="img" aria-label={diagram.title}>
      <rect x="12" y="10" width="336" height="176" rx="10" className="patient-svg__frame" />
      <rect
        x="24"
        y="22"
        width="312"
        height="52"
        rx="8"
        className={step1 ? "patient-svg__node is-active" : "patient-svg__node"}
      />
      <text x="34" y="42" className="patient-svg__label">
        警報の鳴りやすさ（{sensitivity}/5）
      </text>
      <rect x="34" y="50" width="292" height="14" rx="6" className="patient-svg__track" />
      <rect x="34" y="50" width={barW} height="14" rx="6" className="patient-svg__bar-load" />

      <rect
        x="24"
        y="86"
        width="146"
        height="46"
        rx="8"
        className={step0 || step2 ? "patient-svg__node is-active" : "patient-svg__node"}
      />
      <text x="97" y="114" textAnchor="middle" className="patient-svg__label">
        見えた事実
      </text>

      <rect
        x="190"
        y="86"
        width="146"
        height="46"
        rx="8"
        className={step2 ? "patient-svg__node is-active" : "patient-svg__node"}
      />
      <text x="263" y="114" textAnchor="middle" className="patient-svg__label">
        浮かんだ予想
      </text>

      <rect
        x="24"
        y="142"
        width="312"
        height="32"
        rx="8"
        className={step3 ? "patient-svg__node is-active" : "patient-svg__node"}
      />
      <text x="180" y="163" textAnchor="middle" className="patient-svg__label">
        {step3 ? "現実の危険があるときは安全・相談を優先" : "2 行に分けると未確認の部分が見えやすい"}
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

  const presets = PRESETS_BY_DIAGRAM[diagram.id];

  return (
    <section className="media-card" aria-labelledby={titleId}>
      <div className="patient-card__head">
        <span className="patient-chip">仕組みアニメ（{diagram.durationSeconds} 秒）</span>
        <span className="patient-chip">医学レビュー未実施</span>
      </div>
      <h4 id={titleId}>{diagram.title}</h4>
      <p className="patient-note">{diagram.shortCopy}</p>

      <div className="patient-chip-row" role="group" aria-label="場面のプリセット">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className="patient-pill"
            onClick={() => {
              setValues({ ...preset.values });
            }}
          >
            例：{preset.label}
          </button>
        ))}
      </div>

      <PatientDiagramSvg diagram={diagram} values={values} activeStep={activeStep} staticMode={staticMode} />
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
          <div className="patient-chip-row" role="group" aria-label="段階を直接選ぶ">
            {diagram.steps.map((stepText, idx) => (
              <button
                key={stepText}
                type="button"
                className={idx === activeStep ? "patient-pill is-active" : "patient-pill"}
                aria-pressed={idx === activeStep}
                onClick={() => {
                  setPlaying(false);
                  setActiveStep(idx);
                }}
              >
                段階 {idx + 1}
              </button>
            ))}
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
