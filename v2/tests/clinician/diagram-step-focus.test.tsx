// @vitest-environment jsdom
// 段3（C-10）: 図解 5 本の「段階の説明」と「図の強調」をそろえる。
// 強調する部品は STEP_FOCUS の表だけで決まる。表の行数は段階の数と同じで、表に書いた部品は図に実在し、
// 各段階で強調される部品（data-focus="true"）は表のとおり。静止ステップ図ではどこも強調しない。
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { STEP_FOCUS } from "../../src/clinician/animations/diagrams.tsx";
import { MechanismDiagram } from "../../src/clinician/animations/MechanismDiagram.tsx";
import { ANIMATIONS_BY_ID } from "../../src/clinician/clinicianData.ts";
import { ANIMATION_IDS, type AnimationDefinition, type AnimationId } from "../../src/clinician/model/caseTypes.ts";

afterEach(() => {
  cleanup();
});

const definition = (id: AnimationId): AnimationDefinition => {
  const def = ANIMATIONS_BY_ID.get(id);
  if (def === undefined) {
    throw new Error(`missing animation ${id}`);
  }
  return def;
};

const partsIn = (container: HTMLElement, selector: string): string[] =>
  [...container.querySelectorAll(`svg ${selector}`)].map((element) => element.getAttribute("data-part") ?? "").sort();

describe("図解の段階と強調（C-10）", () => {
  it.each(ANIMATION_IDS)("%s: the table has one row per step, and every part it names exists in the figure", (id) => {
    const def = definition(id);
    expect(STEP_FOCUS[id]).toHaveLength(def.steps.length);
    const { container } = render(<MechanismDiagram definition={def} reducedMotion={false} />);
    const parts = new Set(partsIn(container, "[data-part]"));
    for (const part of STEP_FOCUS[id].flat()) {
      expect(parts.has(part), `${id}: part ${part}`).toBe(true);
    }
  });

  it.each(ANIMATION_IDS)("%s: each step emphasises exactly the parts in the table", (id) => {
    const def = definition(id);
    const { container } = render(<MechanismDiagram definition={def} reducedMotion={false} />);
    const stepGroup = screen.getByRole("group", { name: /段階を直接選ぶ/u });
    def.steps.forEach((_, index) => {
      fireEvent.click(within(stepGroup).getByRole("button", { name: `段階 ${String(index + 1)}` }));
      expect(screen.getByTestId("anim-active-step").textContent).toContain(def.steps[index] ?? "");
      expect(partsIn(container, '[data-focus="true"]'), `${id} step ${String(index + 1)}`).toEqual([...(STEP_FOCUS[id][index] ?? [])].sort());
    });
  });

  it("pins the steps whose emphasis used to disagree with the text", () => {
    // 3.「不規則な飲み方は、再発の危険を高める」→ 症状の安定（直す前は「生活の支え」を強調）
    expect(STEP_FOCUS["anim-med-vs-function"][2]).toEqual(["stability"]);
    // 4.「副作用の評価と、生活を支える手立てを並べて見る」→ 負担と支え（直す前は「生活の機能」）
    expect(STEP_FOCUS["anim-med-vs-function"][3]).toEqual(["burden", "support"]);
    // 1.「強い脅威で、相手の心を思い描く力が落ちる」→ 心の模型と相手の意図（直す前は「観察事実」）
    expect(STEP_FOCUS["anim-defense-projection"][0]).toEqual(["model", "intent"]);
    // 2.「見逃しの損失が大きいと基準が低くなる」→ 損失と推奨目安、3.「誤報が増え見逃しが減る」→ 割合（直す前は 1 段ずれていた）
    expect(STEP_FOCUS["anim-smoke-detector"][1]).toEqual(["miss-cost", "optimal-line"]);
    expect(STEP_FOCUS["anim-smoke-detector"][2]).toEqual(["ratio"]);
    // 5. 直す前は 5 本とも、最後の段階でどこも強調していなかった
    expect(STEP_FOCUS["anim-avoidance-loop"][4]).toEqual(["return", "anxiety"]);
    expect(STEP_FOCUS["anim-friction-energy"][4]).toEqual(["energy", "result"]);
    expect(STEP_FOCUS["anim-smoke-detector"][4]).toEqual(["threshold", "optimal-line"]);
    expect(STEP_FOCUS["anim-defense-projection"][4]).toEqual(["model"]);
    // 薬の図の最後の段階は「判断は主治医との話し合いで」という図の外の話なので、あえてどこも強調しない
    expect(STEP_FOCUS["anim-med-vs-function"][4]).toEqual([]);
  });

  it("emphasises nothing in the static step figure (reduced motion)", () => {
    for (const id of ANIMATION_IDS) {
      const { container, unmount } = render(<MechanismDiagram definition={definition(id)} reducedMotion />);
      expect(partsIn(container, '[data-focus="true"]'), id).toEqual([]);
      unmount();
    }
  });
});
