/**
 * おかえり設計バナー（spec/SPEC-patient-skill-studio.md 第 3 節 第 1 柱）。
 * - 休眠期間を責める言葉や連続日数リセットは一切出さず、静かな安全固定文体で 3 択だけを提示する。
 */
import { useId } from "react";
import type { SafetyLockedCopy } from "../model/types.ts";

export interface WelcomeBackBannerProps {
  readonly safetyCopy: SafetyLockedCopy;
  readonly onOpenPocket: () => void;
  readonly onQuickView: () => void;
  readonly onRest: () => void;
}

export function WelcomeBackBanner({ safetyCopy, onOpenPocket, onQuickView, onRest }: WelcomeBackBannerProps) {
  const titleId = useId();
  return (
    <section className="patient-welcome" aria-labelledby={titleId}>
      <h2 id={titleId}>{safetyCopy.welcomeBackHeading}</h2>
      <p className="patient-welcome__body">{safetyCopy.welcomeBackBody}</p>
      <div className="patient-welcome__actions">
        <button type="button" className="patient-btn patient-btn--primary" onClick={onOpenPocket}>
          {safetyCopy.welcomeChoicePocket}
        </button>
        <button type="button" className="patient-btn" onClick={onQuickView}>
          {safetyCopy.welcomeChoiceShort}
        </button>
        <button type="button" className="patient-btn" onClick={onRest}>
          {safetyCopy.welcomeChoiceRest}
        </button>
      </div>
    </section>
  );
}
