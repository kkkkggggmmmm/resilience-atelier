// @vitest-environment jsdom
// Task 26 (TDD): Space 1 今すぐポケット (starter lines, If-Then pocket, PersonalResource distinction,
// Clinic one-liner confirm -> single-line display -> done separated from delete, welcome-back 3 choices).
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PocketSpace } from "../../src/patient/pocket/PocketSpace.tsx";
import { createEmptyPatientState } from "../../src/patient/store/patientStore.ts";
import { WelcomeBackBanner } from "../../src/patient/studio/WelcomeBackBanner.tsx";
import { PATIENT_TONES } from "../../src/patient/patientData.ts";
import type { PatientStateSnapshot } from "../../src/patient/model/types.ts";
import { savedNow } from "../support/savedNow.ts";

afterEach(() => {
  cleanup();
});

describe("WelcomeBackBanner", () => {
  it("shows calm non-blaming 3 choices and invokes each choice cleanly", () => {
    const onOpenPocket = vi.fn();
    const onQuickView = vi.fn();
    const onRest = vi.fn();
    render(
      <WelcomeBackBanner
        safetyCopy={PATIENT_TONES.safetyLocked}
        onOpenPocket={onOpenPocket}
        onQuickView={onQuickView}
        onRest={onRest}
      />,
    );
    expect(screen.getByRole("heading", { name: /おかえりなさい/u })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /以前の一文を開く/u }));
    fireEvent.click(screen.getByRole("button", { name: /30 秒だけ見る/u }));
    fireEvent.click(screen.getByRole("button", { name: /今日は休む/u }));
    expect(onOpenPocket).toHaveBeenCalledTimes(1);
    expect(onQuickView).toHaveBeenCalledTimes(1);
    expect(onRest).toHaveBeenCalledTimes(1);
  });
});

describe("PocketSpace (Space 1: 今すぐポケット)", () => {
  it("shows zero-input starter lines immediately, lets user save a PersonalResource visually distinct from curated cards, and separates Clinic One-Liner display/done from delete", () => {
    let currentState: PatientStateSnapshot = createEmptyPatientState(1_000);
    const onStateChange = vi.fn((next: PatientStateSnapshot) => {
      currentState = next;
      return savedNow();
    });
    const onOpenSupport = vi.fn();

    const { rerender } = render(
      <PocketSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.friendly}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    // Zero-input starter pocket lines appear immediately for 30s Aha
    expect(screen.getByText(/確認して、午後にお返事します/u)).toBeDefined();

    // Save a starter line in 1 tap
    const saveStarterBtns = screen.getAllByRole("button", { name: /ポケットへ残す/u });
    const firstStarter = saveStarterBtns[0];
    if (firstStarter === undefined) {
      throw new Error("missing starter save button");
    }
    fireEvent.click(firstStarter);
    expect(onStateChange).toHaveBeenCalled();
    expect(currentState.pocketItems).toHaveLength(1);

    rerender(
      <PocketSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.friendly}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    // Add a PersonalResource and confirm visual origin distinction
    fireEvent.change(screen.getByLabelText(/支えの名前/u), { target: { value: "好きな曲の一番だけ聴く" } });
    fireEvent.change(screen.getByLabelText(/いつ・どんなときに助かるか/u), { target: { value: "夕方に頭がいっぱいなとき" } });
    fireEvent.click(screen.getByRole("button", { name: /支えを追加する/u }));
    expect(currentState.personalResources).toHaveLength(1);
    expect(currentState.personalResources[0]?.origin).toBe("personal_resource");

    rerender(
      <PocketSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.friendly}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );
    expect(screen.getByText("自分の工夫・端末内のみ")).toBeDefined();

    // Clinic One-Liner: prepare -> show single-line display -> "見せ終わる" (no delete button inside showing mode!)
    fireEvent.change(screen.getByLabelText(/診察で見せる一文/u), {
      target: { value: "最近、眠気が強くて薬の相談をしたいです。" },
    });
    fireEvent.click(screen.getByRole("button", { name: /この一文を控える/u }));

    rerender(
      <PocketSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.friendly}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /診察で大きく見せる/u }));
    const displayRegion = screen.getByRole("dialog", { name: /診察で見せる一行（表示中）/u });
    expect(displayRegion.textContent).toContain("最近、眠気が強くて薬の相談をしたいです。");
    expect(within(displayRegion).queryByRole("button", { name: /消す|削除/u })).toBeNull();

    // "見せ終わる" returns cleanly without deleting the line
    fireEvent.click(within(displayRegion).getByRole("button", { name: /見せ終わる/u }));
    expect(currentState.clinicLine?.text).toBe("最近、眠気が強くて薬の相談をしたいです。");
  });
});
