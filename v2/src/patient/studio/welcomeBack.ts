/**
 * おかえり設計（休眠復帰時のゼロ摩擦 3 択）＆漸進的オーダーメイドのローカル提案ルール
 * （spec/SPEC-patient-skill-studio.md 第 2.1 節・第 3 節 第 1 柱）。
 * - 休眠日数を責める表現や連続ログイン（ストリーク）のリセットを一切行わない。
 * - TIER_3 モジュールを「日常セルフ提案」へ混ぜない。
 */
import type { SharedModule } from "../../shared/ontology.ts";
import type { PatientStateSnapshot, StudioGear } from "../model/types.ts";

export const WELCOME_BACK_THRESHOLD_DAYS = 7;
export const WELCOME_BACK_THRESHOLD_MS = WELCOME_BACK_THRESHOLD_DAYS * 24 * 60 * 60 * 1_000;

export interface WelcomeBackDecision {
  readonly shouldShow: boolean;
  readonly daysAway: number;
}

export function evaluateWelcomeBack(lastVisitAt: number | undefined, nowMs: number): WelcomeBackDecision {
  if (lastVisitAt === undefined || !Number.isFinite(lastVisitAt) || nowMs <= lastVisitAt) {
    return { shouldShow: false, daysAway: 0 };
  }
  const elapsed = nowMs - lastVisitAt;
  if (elapsed < WELCOME_BACK_THRESHOLD_MS) {
    return { shouldShow: false, daysAway: Math.floor(elapsed / (24 * 60 * 60 * 1_000)) };
  }
  return { shouldShow: true, daysAway: Math.floor(elapsed / (24 * 60 * 60 * 1_000)) };
}

export interface HomeSuggestions {
  readonly recommendedGear: StudioGear;
  readonly suggestedModules: readonly SharedModule[];
  readonly pinnedCount: number;
}

/** 本人のローカル設定・ポケット履歴から静かに提案を整える（クラウドや ML 予測は使わない）。 */
export function computeHomeSuggestions(state: PatientStateSnapshot, modules: readonly SharedModule[]): HomeSuggestions {
  const recommendedGear: StudioGear = state.preferences.preferredGear ?? (state.pocketItems.length === 0 ? "tune" : "practice");
  const selfSkillModules = modules.filter((item) => item.riskTier !== "TIER_3_CONSULT_SAFETY_ONLY" && item.patientCopy.allowSelfPractice);

  const savedSourceIds = new Set(state.pocketItems.map((item) => item.sourceModuleId).filter((id): id is string => id !== undefined));
  const prioritized = [...selfSkillModules].sort((left, right) => {
    const leftSaved = savedSourceIds.has(left.id) ? 1 : 0;
    const rightSaved = savedSourceIds.has(right.id) ? 1 : 0;
    if (leftSaved !== rightSaved) {
      return leftSaved - rightSaved;
    }
    if (left.riskTier !== right.riskTier) {
      return left.riskTier === "TIER_1_SELF_SKILL" ? -1 : 1;
    }
    return left.id.localeCompare(right.id);
  });

  return {
    recommendedGear,
    suggestedModules: prioritized.slice(0, 3),
    pinnedCount: state.pocketItems.filter((item) => item.pinnedInPocket).length,
  };
}
