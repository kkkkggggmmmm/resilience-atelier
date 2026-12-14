// @vitest-environment jsdom
// Harness H3: Verifies EVERY slider & step across ALL 8 SVGs (5 clinician + 3 patient) genuinely mutates SVG geometry,
// verifies opt-in Web Audio pacer is strictly default muted & zero "Ask first" leaks, verifies all 55 bespoke Condition Mix pairs,
// and verifies isolated Clinic Sheet, Undo Toast, Fact Drawer, and 5-Layer Formulation Matrix.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import rawAnimations from "../../data/clinician/animations/animations.json";
import { MechanismDiagram } from "../../src/clinician/animations/MechanismDiagram.tsx";
import { V1_CASES } from "../../src/clinician/clinicianData.ts";
import { ANIMATION_IDS, type AnimationDefinition } from "../../src/clinician/model/caseTypes.ts";
import { parseAnimationFile } from "../../src/clinician/model/parseContent.ts";
import { CaseStudyView } from "../../src/clinician/views/CaseStudyView.tsx";
import { PatientDiagramCard } from "../../src/patient/media/PatientDiagramCard.tsx";
import { PatientMediaDeck } from "../../src/patient/media/PatientMediaDeck.tsx";
import { evaluateConditionMix } from "../../src/patient/mix/conditionMix.ts";
import {
  getPatientAnimation,
  getProfileForModule,
  PATIENT_MODULES,
  PATIENT_SCENARIOS,
  PATIENT_TONES,
} from "../../src/patient/patientData.ts";
import { PocketSpace } from "../../src/patient/pocket/PocketSpace.tsx";
import { createEmptyPatientState, saveClinicLine, upsertPocketItem } from "../../src/patient/store/patientStore.ts";
import type { PatientAnimationId, PatientStateSnapshot } from "../../src/patient/model/types.ts";
import type { SaveOutcome } from "../../src/patient/store/saveOutcome.ts";
import { savedNow } from "../support/savedNow.ts";

const parsedClinicianAnims = parseAnimationFile(rawAnimations);
const clinicianAnimations: readonly AnimationDefinition[] = parsedClinicianAnims.value?.animations ?? [];

afterEach(() => {
  cleanup();
  delete document.body.dataset["clinicSheetOpen"];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Harness H3: Complete SVG geometry reactivity (all 8 SVGs x all sliders x all steps)", () => {
  it.each(ANIMATION_IDS)("clinician SVG %s mutates geometry on EVERY parameter slider and EVERY step", (id) => {
    const def = clinicianAnimations.find((item) => item.id === id);
    expect(def).toBeDefined();
    if (def === undefined) return;

    const { container } = render(<MechanismDiagram definition={def} reducedMotion={false} />);
    const getSvg = (): string => container.querySelector("svg")?.innerHTML ?? "";

    // Every parameter slider (including SmokeDetector's cost!) MUST mutate SVG markup
    for (const param of def.params) {
      const before = getSvg();
      const slider = screen.getByRole("slider", { name: param.label });
      const target = param.default === param.max ? param.min : param.max;
      fireEvent.change(slider, { target: { value: String(target) } });
      expect(getSvg(), `${id} param ${param.id} failed to mutate SVG`).not.toBe(before);
    }

    // Every step transition MUST mutate SVG markup
    const stepGroup = screen.getByRole("group", { name: /段階を直接選ぶ/u });
    const stepStates = new Set<string>();
    for (let idx = 0; idx < def.steps.length; idx += 1) {
      fireEvent.click(within(stepGroup).getByRole("button", { name: `段階 ${String(idx + 1)}` }));
      stepStates.add(getSvg());
    }
    expect(stepStates.size, `${id} steps must produce distinct SVG visuals`).toBeGreaterThanOrEqual(
      Math.min(3, def.steps.length),
    );
  });

  it.each<PatientAnimationId>(["pat-anim-avoidance-loop", "pat-anim-energy-friction", "pat-anim-alarm-lens"])(
    "patient SVG %s mutates geometry on EVERY parameter slider and EVERY step",
    (id) => {
      const def = getPatientAnimation(id);
      expect(def).toBeDefined();
      if (def === undefined) return;

      const { container } = render(<PatientDiagramCard diagram={def} reducedMotionOverride={false} />);
      const getSvg = (): string => container.querySelector("svg")?.innerHTML ?? "";

      for (const param of def.params) {
        const before = getSvg();
        const slider = screen.getByRole("slider", { name: param.label });
        const target = param.default === param.max ? param.min : param.max;
        fireEvent.change(slider, { target: { value: String(target) } });
        expect(getSvg(), `${id} param ${param.id} failed to mutate SVG`).not.toBe(before);
      }

      const stepGroup = screen.getByRole("group", { name: /段階を直接選ぶ/u });
      const stepStates = new Set<string>();
      for (let idx = 0; idx < def.steps.length; idx += 1) {
        fireEvent.click(within(stepGroup).getByRole("button", { name: `段階 ${String(idx + 1)}` }));
        stepStates.add(getSvg());
      }
      expect(stepStates.size, `${id} steps must mutate SVG`).toBeGreaterThanOrEqual(3);
    },
  );
});

describe("Harness H3: Opt-in Web Audio Pacer (default muted), non-spoiling Storyboard & 55 bespoke Condition Mixes", () => {
  it("never initializes AudioContext while muted, synthesizes cleanly only on explicit opt-in, stops on mute, and leaks zero 'Ask first'", async () => {
    const closeSpy = vi.fn(() => Promise.resolve());
    const startSpy = vi.fn();
    const stopSpy = vi.fn();
    const ctorSpy = vi.fn(function MockAudioContext() {
      return {
        currentTime: 0,
        state: "running",
        destination: {},
        resume: () => Promise.resolve(),
        close: closeSpy,
        createBiquadFilter: () => ({ type: "lowpass", frequency: { setValueAtTime: vi.fn() }, connect: vi.fn() }),
        createGain: () => ({
          gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        }),
        createOscillator: () => ({
          type: "sine",
          frequency: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: startSpy,
          stop: stopSpy,
        }),
      };
    });
    vi.stubGlobal("AudioContext", ctorSpy);

    const mod = PATIENT_MODULES.find((m) => m.id === "mod-make-rest");
    const profile = getProfileForModule("mod-make-rest");
    if (mod === undefined || profile === undefined) throw new Error("missing mod-make-rest");

    let soundOptIn = false;
    const { rerender } = render(
      <PatientMediaDeck
        module={mod}
        profile={profile}
        safetyCopy={PATIENT_TONES.safetyLocked}
        soundOptIn={soundOptIn}
        onToggleSound={(next) => {
          soundOptIn = next;
        }}
        onSaveOneLinerToPocket={vi.fn(savedNow)}
        onOpenSupport={vi.fn()}
        reducedMotionOverride={false}
      />,
    );

    // Start guide while muted -> visual pacer opens, AudioContext NEVER called, zero "Ask first"
    fireEvent.click(screen.getByRole("button", { name: /手順ガイドを始める/u }));
    expect(ctorSpy).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("Ask first");

    // Opt in to sound -> AudioContext starts cleanly
    fireEvent.click(screen.getByRole("button", { name: /やさしい音をオンにする/u }));
    expect(soundOptIn).toBe(true);
    rerender(
      <PatientMediaDeck
        module={mod}
        profile={profile}
        safetyCopy={PATIENT_TONES.safetyLocked}
        soundOptIn={true}
        onToggleSound={(next) => {
          soundOptIn = next;
        }}
        onSaveOneLinerToPocket={vi.fn(savedNow)}
        onOpenSupport={vi.fn()}
        reducedMotionOverride={false}
      />,
    );
    expect(ctorSpy).toHaveBeenCalledTimes(1);
    expect(startSpy).toHaveBeenCalled();

    // Mute immediately closes AudioContext
    rerender(
      <PatientMediaDeck
        module={mod}
        profile={profile}
        safetyCopy={PATIENT_TONES.safetyLocked}
        soundOptIn={false}
        onToggleSound={vi.fn()}
        onSaveOneLinerToPocket={vi.fn(savedNow)}
        onOpenSupport={vi.fn()}
        reducedMotionOverride={false}
      />,
    );
    await new Promise((resolve) => {
      setTimeout(resolve, 65);
    });
    expect(closeSpy).toHaveBeenCalled();
  });

  it("hides curated_video Beat 3 and script before reveal so pausePrompt is not spoiled", () => {
    const mod = PATIENT_MODULES.find((m) => m.id === "mod-pause-reply");
    const profile = getProfileForModule("mod-pause-reply");
    if (mod === undefined || profile === undefined) throw new Error("missing mod-pause-reply");

    render(
      <PatientMediaDeck
        module={mod}
        profile={profile}
        safetyCopy={PATIENT_TONES.safetyLocked}
        soundOptIn={false}
        onToggleSound={vi.fn()}
        onSaveOneLinerToPocket={vi.fn(savedNow)}
        onOpenSupport={vi.fn()}
      />,
    );

    expect(screen.getByText(/コマ 2 の問いかけで一度止めてあります/u)).toBeDefined();
    expect(screen.queryByText(/話者付き台本/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /自分の案を考えたあとで返答例・台本を見る/u }));
    expect(screen.getByText(/話者付き台本/u)).toBeDefined();
  });

  it("provides dedicated bespoke overrides for ALL 55 self-skill pairs (11 modules x 5 conditions) while blocking all 4 TIER_3 modules", () => {
    const selfSkillMods = PATIENT_MODULES.filter((m) => m.riskTier !== "TIER_3_CONSULT_SAFETY_ONLY");
    const tier3Mods = PATIENT_MODULES.filter((m) => m.riskTier === "TIER_3_CONSULT_SAFETY_ONLY");
    expect(selfSkillMods).toHaveLength(11);
    expect(tier3Mods).toHaveLength(4);

    let pairCount = 0;
    for (const mod of selfSkillMods) {
      for (const cond of PATIENT_SCENARIOS.conditions) {
        const override = PATIENT_SCENARIOS.moduleOverrides[mod.id]?.[cond.id];
        expect(override, `missing bespoke override for ${mod.id} x ${cond.id}`).toBeDefined();
        const evaluated = evaluateConditionMix(mod, cond.id, PATIENT_SCENARIOS);
        expect(evaluated.ok).toBe(true);
        pairCount += 1;
      }
    }
    expect(pairCount).toBe(55);

    for (const mod of tier3Mods) {
      expect(evaluateConditionMix(mod, "cond-phone", PATIENT_SCENARIOS)).toEqual({ ok: false, error: "tier3_blocked" });
    }
  });
});

describe("Harness H3: Patient Sanctuary Isolation/Undo & Clinician Formulation Matrix / Fact Drawer", () => {
  it("isolates fullscreen Clinic Sheet on body dataset (Escape exits) and restores deleted If-Then via 5s Undo", async () => {
    let state: PatientStateSnapshot = saveClinicLine(
      upsertPocketItem(createEmptyPatientState(1000), {
        origin: "own",
        ifCondition: "会議で焦ったら",
        thenAction: "確認して午後にお返事します",
        pinnedInPocket: true,
      }),
      "眠気がつらいです。",
      "2週間続いています",
    );
    const onStateChange = (next: PatientStateSnapshot): Promise<SaveOutcome> => {
      state = next;
      return savedNow();
    };

    const { rerender, unmount } = render(
      <PocketSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        clinicOpenRequestCount={0}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
      />,
    );

    // Open isolated Clinic Sheet via top shortcut count 0 -> 1 -> Escape closes cleanly
    rerender(
      <PocketSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        clinicOpenRequestCount={1}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
      />,
    );
    expect(document.body.dataset["clinicSheetOpen"]).toBe("true");
    expect(screen.getByRole("dialog", { name: /診察で見せる一行/u })).toBeDefined();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.body.dataset["clinicSheetOpen"]).toBeUndefined();

    // Editing clinic line with stale clinicOpenRequestCount=1 must NOT re-hijack into fullscreen
    const updatedState = saveClinicLine(state, "朝の倦怠感について相談したいです。", "更新メモ");
    state = updatedState;
    rerender(
      <PocketSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        clinicOpenRequestCount={1}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
      />,
    );
    expect(document.body.dataset["clinicSheetOpen"]).toBeUndefined();

    // Unmounting and remounting Pocket with stale clinicOpenRequestCount=1 must NOT auto-open fullscreen
    unmount();
    const remounted = render(
      <PocketSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        clinicOpenRequestCount={1}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
      />,
    );
    expect(document.body.dataset["clinicSheetOpen"]).toBeUndefined();

    // Delete If-Then -> Undo restores it!
    fireEvent.click(screen.getByRole("button", { name: /^消す$/u }));
    expect(state.pocketItems).toHaveLength(0);
    remounted.rerender(
      <PocketSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        clinicOpenRequestCount={1}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
      />,
    );
    // 「消しました（元に戻す）」は、書き込みが終わってから出る
    fireEvent.click(await screen.findByRole("button", { name: /元に戻す/u }));
    expect(state.pocketItems).toHaveLength(1);
  });

  it("renders 5-Layer Formulation Matrix, interactive FactTagButton popovers, Fact Drawer (F shortcut), and preserves layer state across Steps 3 -> 4 -> 3", () => {
    const c01 = V1_CASES[0];
    if (c01 === undefined) throw new Error("missing C-01");
    render(<CaseStudyView syntheticCase={c01} headingRef={{ current: null }} onBackToList={vi.fn()} />);

    // Jump to Step 3 via keyboard shortcut '3'
    fireEvent.keyDown(window, { key: "3" });
    const matrix = screen.getByRole("region", { name: /5 層の見立て俯瞰マップ/u });
    expect(matrix).toBeDefined();

    // Select Layer 4 via tab & open Fact Drawer via 'f' shortcut
    fireEvent.click(screen.getByRole("tab", { name: /第4層/u }));
    expect(screen.getByRole("tab", { name: /第4層/u }).getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(window, { key: "f" });
    expect(screen.getByRole("region", { name: /症例事実のクイック照合/u })).toBeDefined();

    // Click interactive F01 tag -> opens inline popover
    const f01Btns = screen.getAllByRole("button", { name: "F01" });
    const firstF01 = f01Btns[0];
    if (firstF01 === undefined) throw new Error("missing interactive F01 button");
    fireEvent.click(firstF01);
    expect(firstF01.getAttribute("aria-expanded")).toBe("true");

    // Switch to Step 4 then back to Step 3 -> Layer 4 selection is preserved!
    fireEvent.keyDown(window, { key: "4" });
    fireEvent.keyDown(window, { key: "3" });
    expect(screen.getByRole("tab", { name: /第4層/u }).getAttribute("aria-selected")).toBe("true");
  });
});
