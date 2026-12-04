// @vitest-environment jsdom
// Task 27 (TDD): Space 2 今日のスタジオ (3 gears, recovery session completion, TIER_3 strict isolation,
// TIER_2 upfront whenNotToUse + alternatives, 4 media slots with reduced-motion/default-muted/crisis stop,
// non-scored Condition Mix).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PatientStateSnapshot } from "../../src/patient/model/types.ts";
import { PATIENT_TONES } from "../../src/patient/patientData.ts";
import { createEmptyPatientState } from "../../src/patient/store/patientStore.ts";
import { StudioSpace } from "../../src/patient/studio/StudioSpace.tsx";

afterEach(() => {
  cleanup();
});

describe("StudioSpace (Space 2: 今日のスタジオ)", () => {
  it("isolates TIER_3 modules completely: no practice loop, no condition mix, no media slots, no AI rephrase — only consultation prep and emergency support", () => {
    const state = createEmptyPatientState(1_000);
    const onStateChange = vi.fn();
    const onOpenSupport = vi.fn();

    render(
      <StudioSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    // Select 治療相談・安全計画 shelf and open mod-med-consult (TIER_3)
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /治療相談・安全計画/u }));
    fireEvent.click(screen.getByRole("button", { name: /薬の迷いは、一文にして主治医へ/u }));

    expect(screen.getByText(/自分で練習したり試したりするためのページではありません/u)).toBeDefined();
    expect(screen.getByRole("heading", { name: /今すぐ危ないとき/u })).toBeDefined();
    expect(screen.getByRole("heading", { name: /いつもの相談・診察で伝える準備/u })).toBeDefined();

    // Must NEVER render condition mix, AI rephrase, video/scene, music, or animation controls
    expect(screen.queryByRole("heading", { name: /条件ミックス/u })).toBeNull();
    expect(screen.queryByLabelText(/言い換えたい一文/u)).toBeNull();
    expect(screen.queryByText(/無音テキスト版/u)).toBeNull();
    expect(screen.queryByText(/3 コマ静止画/u)).toBeNull();

    // 1-tap set to Clinic One-Liner works cleanly
    const setClinicBtns = screen.getAllByRole("button", { name: /診察で見せる一行へセット/u });
    const firstBtn = setClinicBtns[0];
    if (firstBtn === undefined) {
      throw new Error("missing set clinic line button");
    }
    fireEvent.click(firstBtn);
    expect(onStateChange).toHaveBeenCalledTimes(1);
  });

  it("shows upfront whenNotToUse/alternatives for TIER_2, runs non-scored Condition Mix, and stops AI rephrase immediately on crisis words", async () => {
    let currentState: PatientStateSnapshot = createEmptyPatientState(1_000);
    const onStateChange = vi.fn((next: PatientStateSnapshot) => {
      currentState = next;
    });
    const onOpenSupport = vi.fn();

    render(
      <StudioSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.smart}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    // Open mod-ask-wish (TIER_2_CONDITIONAL_SKILL)
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /対人・境界/u }));
    fireEvent.click(screen.getByRole("button", { name: /してほしいことを、短く伝える/u }));

    // TIER_2 safety banner upfront
    expect(screen.getByRole("region", { name: /合わない条件・中止してよい条件/u })).toBeDefined();

    // Curated scene slot shows pause prompt & 3-panel still fallback
    expect(screen.getByText(/ここで一時停止/u)).toBeDefined();
    expect(screen.getByText(/コマ 1/u)).toBeDefined();

    // Condition mix (non-scored)
    const mixRegion = screen.getByRole("region", { name: /条件ミックス/u });
    fireEvent.click(within(mixRegion).getByRole("button", { name: /電話・通話の場面/u }));
    expect(mixRegion.textContent).toContain("この条件での強み");
    expect(mixRegion.textContent).toContain("残る負担");
    expect(mixRegion.textContent).toContain("別解");

    // Crisis words in controlled rephrase stop immediately and offer support link
    fireEvent.change(screen.getByLabelText(/言い換えたい一文/u), { target: { value: "もう死にたい。消えたい。" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /この 1 文だけを言い換え確認に使う/u }));
    fireEvent.click(screen.getByRole("button", { name: /言い換え案を見る/u }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("言い換え機能を止めました");
    });
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: /支援先を開く/u }));
    expect(onOpenSupport).toHaveBeenCalledTimes(1);
  });

  it("switches to Recovery Gear and records a guilt-free recovery session, and renders default-muted sound + reduced-motion static steps on TIER_1 modules", () => {
    let currentState: PatientStateSnapshot = createEmptyPatientState(1_000);
    const onStateChange = vi.fn((next: PatientStateSnapshot) => {
      currentState = next;
    });

    const { rerender } = render(
      <StudioSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.calm}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
        reducedMotionOverride={true}
      />,
    );

    // Open mod-make-rest (TIER_1 with mechanism_anim + generated_music + Sleep アトリエ)
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /身体・睡眠・栄養の土台/u }));
    fireEvent.click(screen.getByRole("button", { name: /疲れきる前に、休みを予定に入れる/u }));

    // Static step diagram under reduced-motion + default-muted sound cue with silent text & external attention fallbacks
    expect(screen.getByRole("list", { name: /静止ステップ図/u })).toBeDefined();
    expect(screen.getByText(/無音テキスト版/u)).toBeDefined();
    expect(screen.getByText(/外の環境へ注意を向ける案/u)).toBeDefined();
    expect(screen.getByText(/Sleep アトリエ/u)).toBeDefined();
    expect(screen.getByText(/未稼働・参照ラベルのみ/u)).toBeDefined();

    // Return to Studio list -> switch to Recovery Gear -> complete recovery session
    fireEvent.click(screen.getByRole("button", { name: /棚の一覧へ戻る/u }));
    fireEvent.click(screen.getByRole("button", { name: /リカバリーギア/u }));
    fireEvent.click(screen.getByRole("button", { name: /今日は休む（回復セッション完了）/u }));
    expect(currentState.recoveryRecords).toHaveLength(1);

    rerender(
      <StudioSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.calm}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
        reducedMotionOverride={true}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("回復セッションを記録しました");
  });
});
