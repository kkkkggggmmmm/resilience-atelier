/**
 * 条件ミックス遊びエンジン（spec/SPEC-patient-skill-studio.md 第 3 節 統合要素 B）。
 * - TIER_1・TIER_2 のみに限定し、TIER_3 は型・実行時の両方で拒否する。
 * - 正誤採点・点数は一切持たず、「この条件での強み／残る負担／別解／持ち帰り一文」を返す。
 */
import type { SharedModule } from "../../shared/ontology.ts";
import { err, ok, type Result } from "../../shared/result.ts";
import type { MixResultGuidance, PatientMixAndRephraseSeed } from "../model/types.ts";

export type ConditionMixError = "tier3_blocked" | "unknown_condition";

export function evaluateConditionMix(
  module: SharedModule,
  conditionId: string,
  scenarios: PatientMixAndRephraseSeed,
): Result<MixResultGuidance, ConditionMixError> {
  if (module.riskTier === "TIER_3_CONSULT_SAFETY_ONLY" || !module.patientCopy.allowSelfPractice) {
    return err("tier3_blocked");
  }

  const conditionExists = scenarios.conditions.some((cond) => cond.id === conditionId);
  if (!conditionExists) {
    return err("unknown_condition");
  }

  const override = scenarios.moduleOverrides[module.id]?.[conditionId];
  if (override !== undefined) {
    return ok(override);
  }

  const fallback = scenarios.conditionDefaults[conditionId];
  if (fallback === undefined) {
    return err("unknown_condition");
  }

  const defaultLine = module.patientCopy.oneLiners[0] ?? module.patientCopy.headline;
  return ok({
    strength: `${module.patientCopy.headline}：${fallback.strength}`,
    remainingBurden: fallback.remainingBurden,
    alternative: `${fallback.alternative}（合わないとき：${module.patientCopy.alternatives[0] ?? "今は見送る"}）`,
    takeawayIf: fallback.takeawayIf,
    takeawayThen: defaultLine,
  });
}
