/**
 * 条件ミックス遊びパネル（spec/SPEC-patient-skill-studio.md 第 3 節 統合要素 B）。
 * - TIER_1・TIER_2 のみで表示し、TIER_3 には一切描画しない。
 * - 11 スキル × 5 生活条件の全 55 通りに固有の強み・残る負担・別解・持ち帰り一文を用意。
 * - 正誤採点・点数・減点を一切設けず、スキルカードと生活条件カードを重ねる感覚で試せる。
 */
import { useId, useState } from "react";
import type { SharedModule } from "../../shared/ontology.ts";
import { IconCheck } from "../../shell/icons.tsx";
import { PATIENT_SCENARIOS } from "../patientData.ts";
import type { SaveOutcome } from "../store/saveOutcome.ts";
import { evaluateConditionMix } from "./conditionMix.ts";

export interface ConditionMixPanelProps {
  readonly module: SharedModule;
  readonly introCopy: string;
  readonly onRecordTriedMix: (moduleId: string, conditionId: string) => void;
  /** ポケットへ持ち帰る。返す約束（Promise）は、端末への書き込みが終わってから結果を渡す（書けなかったことは呼び出し元がすぐ下で伝える） */
  readonly onSaveTakeaway: (ifCondition: string, thenAction: string, settingTag: string, sourceModuleId: string) => Promise<SaveOutcome>;
}

export function ConditionMixPanel({ module, introCopy, onRecordTriedMix, onSaveTakeaway }: ConditionMixPanelProps) {
  const headingId = useId();
  const [selectedConditionId, setSelectedConditionId] = useState<string | undefined>(undefined);
  const [triedSet, setTriedSet] = useState<ReadonlySet<string>>(() => new Set());
  const [savedConditionId, setSavedConditionId] = useState<string | undefined>(undefined);

  if (module.riskTier === "TIER_3_CONSULT_SAFETY_ONLY" || !module.patientCopy.allowSelfPractice) {
    return null;
  }

  const activeCondition = PATIENT_SCENARIOS.conditions.find((c) => c.id === selectedConditionId);
  const outcome =
    selectedConditionId === undefined ? undefined : evaluateConditionMix(module, selectedConditionId, PATIENT_SCENARIOS);

  return (
    <section className="media-card mix-panel" aria-labelledby={headingId}>
      <div className="patient-card__head">
        <span className="patient-chip">条件ミックス遊び（任意・採点なし）</span>
        <span className="patient-chip">5 条件すべて専用ガイド付き</span>
      </div>
      <h4 id={headingId}>条件ミックス：生活の条件を重ねて試す</h4>
      <p className="patient-note">{introCopy}</p>

      <div className="mix-stage-banner" aria-hidden="true">
        <span className="mix-stage-card">{module.patientCopy.headline}</span>
        <span className="mix-stage-op">×</span>
        <span className={activeCondition !== undefined ? "mix-stage-card is-chosen" : "mix-stage-card is-empty"}>
          {activeCondition?.label ?? "下の条件カードを 1 つ選ぶ"}
        </span>
      </div>

      <div className="patient-chip-row" role="group" aria-label="生活の条件カード">
        {PATIENT_SCENARIOS.conditions.map((cond) => {
          const pressed = selectedConditionId === cond.id;
          const tried = triedSet.has(cond.id);
          return (
            <button
              key={cond.id}
              type="button"
              className={pressed ? "patient-pill is-active" : "patient-pill"}
              aria-pressed={pressed}
              onClick={() => {
                setSelectedConditionId(cond.id);
                setTriedSet((prev) => new Set(prev).add(cond.id));
                onRecordTriedMix(module.id, cond.id);
              }}
            >
              {tried && !pressed ? <IconCheck /> : null}
              <span>{cond.label}</span>
            </button>
          );
        })}
      </div>

      {activeCondition !== undefined && outcome?.ok === true ? (
        <div className="mix-result" aria-live="polite">
          <p className="patient-note">条件：{activeCondition.label}（{activeCondition.detail}）</p>
          <dl className="mix-result__grid">
            <div>
              <dt>この条件での強み</dt>
              <dd>{outcome.value.strength}</dd>
            </div>
            <div>
              <dt>残る負担</dt>
              <dd>{outcome.value.remainingBurden}</dd>
            </div>
            <div>
              <dt>別解（合わないとき）</dt>
              <dd>{outcome.value.alternative}</dd>
            </div>
          </dl>
          {/* ポケットに残るときと同じ形（もし：／まず：）で見せる。「もし「〜たら」なら」と条件を重ねない（B-11） */}
          <div className="mix-takeaway">
            <p>
              <strong>持ち帰り案</strong>
            </p>
            <p className="mix-takeaway__line">
              <strong>もし：</strong>
              {outcome.value.takeawayIf}
            </p>
            <p className="mix-takeaway__line">
              <strong>まず：</strong>
              {outcome.value.takeawayThen}
            </p>
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              onClick={() => {
                const conditionId = activeCondition.id;
                // 「持ち帰りました」は、端末への書き込みが終わってから出す
                void onSaveTakeaway(outcome.value.takeawayIf, outcome.value.takeawayThen, activeCondition.label, module.id).then(
                  (saved) => {
                    if (saved === "saved") {
                      setSavedConditionId(conditionId);
                    }
                  },
                );
              }}
            >
              {savedConditionId === activeCondition.id ? <IconCheck /> : null}
              {savedConditionId === activeCondition.id
                ? "ポケットへ持ち帰りました"
                : "この条件の If-Then をポケットへ持ち帰る"}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
