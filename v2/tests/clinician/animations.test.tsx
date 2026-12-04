// @vitest-environment jsdom
// Task 14: 5 dynamic mechanism SVG diagrams with parameter sliders, accessible narration,
// play/stop controls, and static step-diagram fallback under prefers-reduced-motion.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import rawAnimations from "../../data/clinician/animations/animations.json";
import { MechanismDiagram } from "../../src/clinician/animations/MechanismDiagram.tsx";
import { ANIMATION_IDS, type AnimationDefinition } from "../../src/clinician/model/caseTypes.ts";
import { parseAnimationFile } from "../../src/clinician/model/parseContent.ts";

const loadAnimations = (): readonly AnimationDefinition[] => {
  const parsed = parseAnimationFile(rawAnimations);
  if (parsed.value === undefined) {
    throw new Error("failed to parse animations.json");
  }
  return parsed.value.animations;
};

const animations = loadAnimations();

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("MechanismDiagram (5 dynamic SVG diagrams)", () => {
  it.each(ANIMATION_IDS)("renders %s with an SVG, schematic notice, review status, and interactive sliders that update narration and graphic", (id) => {
    const def = animations.find((item) => item.id === id);
    expect(def).toBeDefined();
    if (def === undefined) {
      return;
    }

    const { container } = render(<MechanismDiagram definition={def} reducedMotion={false} />);
    expect(screen.getByRole("heading", { name: def.title })).toBeDefined();
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.textContent).toContain("説明用の模式図");
    expect(container.textContent).toContain("医学レビュー未実施");
    expect(container.textContent).toContain(def.doNotOverclaim);

    const narration = screen.getByTestId(`anim-narration-${id}`);
    const beforeNarration = narration.textContent;
    const beforeSvg = container.querySelector("svg")?.innerHTML ?? "";

    const firstParam = def.params[0];
    expect(firstParam).toBeDefined();
    if (firstParam === undefined) {
      return;
    }
    const slider = screen.getByRole("slider", { name: firstParam.label });
    const nextValue = firstParam.default === firstParam.max ? firstParam.min : firstParam.max;
    fireEvent.change(slider, { target: { value: String(nextValue) } });

    expect(narration.textContent).not.toBe(beforeNarration);
    expect(container.querySelector("svg")?.innerHTML ?? "").not.toBe(beforeSvg);
  });

  it("never autoplays, starts step progression on Play, and stops immediately on Stop", () => {
    vi.useFakeTimers();
    const def = animations[0];
    if (def === undefined) {
      throw new Error("missing animation");
    }
    render(<MechanismDiagram definition={def} reducedMotion={false} />);

    const playButton = screen.getByRole("button", { name: /段階を再生/u });
    expect(playButton).toBeDefined();
    expect(screen.getByTestId("anim-active-step").textContent).toContain(def.steps[0] ?? "");

    // Even if time passes before pressing Play, step does not advance automatically.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId("anim-active-step").textContent).toContain(def.steps[0] ?? "");

    // Press Play -> advances step over interval.
    fireEvent.click(playButton);
    const stopButton = screen.getByRole("button", { name: "停止" });
    expect(stopButton).toBeDefined();

    const stepMs = Math.round((def.durationSeconds * 1000) / def.steps.length);
    act(() => {
      vi.advanceTimersByTime(stepMs + 50);
    });
    expect(screen.getByTestId("anim-active-step").textContent).toContain(def.steps[1] ?? "");

    // Press Stop -> no further advancement.
    fireEvent.click(stopButton);
    const frozenText = screen.getByTestId("anim-active-step").textContent;
    act(() => {
      vi.advanceTimersByTime(stepMs * 3);
    });
    expect(screen.getByTestId("anim-active-step").textContent).toBe(frozenText);
  });

  it("omits playback buttons and shows all steps as a static step diagram under prefers-reduced-motion, while keeping sliders usable", () => {
    const def = animations[1];
    if (def === undefined) {
      throw new Error("missing animation");
    }
    render(<MechanismDiagram definition={def} reducedMotion={true} />);

    expect(screen.queryByRole("button", { name: /段階を再生/u })).toBeNull();
    expect(screen.queryByRole("button", { name: "停止" })).toBeNull();

    const staticList = screen.getByRole("list", { name: "静止ステップ図" });
    const items = within(staticList).getAllByRole("listitem");
    expect(items).toHaveLength(def.steps.length);

    // Sliders still work without motion.
    const firstParam = def.params[0];
    if (firstParam !== undefined) {
      const slider = screen.getByRole("slider", { name: firstParam.label });
      fireEvent.change(slider, { target: { value: String(firstParam.max) } });
      expect((slider as HTMLInputElement).value).toBe(String(firstParam.max));
    }
  });
});
