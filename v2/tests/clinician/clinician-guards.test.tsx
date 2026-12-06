// @vitest-environment jsdom
// Guards over the whole clinician area, not just one sample case: all 10 cases, every step, every lens tab and every
// slider setting of the five figures. They lock in what the spec forbids (a place to type about a real patient,
// storing anything, naming a drug or a dose, claiming a review that has not happened) and what every lens owes the
// reader (its five fields, an evidence badge, and a competing hypothesis for L3 and L4).
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeAnimationState } from "../../src/clinician/animations/diagrams.tsx";
import { ANIMATIONS_BY_ID, V1_CASES } from "../../src/clinician/clinicianData.ts";
import { ANIMATION_IDS, LENS_LAYERS } from "../../src/clinician/model/caseTypes.ts";
import { findClinicalGuardHits } from "../../src/clinician/model/clinicalGuard.ts";
import { ClinicianWorkspace } from "../../src/clinician/views/ClinicianWorkspace.tsx";

let storageWrites: ReturnType<typeof vi.spyOn>;
let factTagsOpened = 0;

beforeEach(() => {
  storageWrites = vi.spyOn(Storage.prototype, "setItem");
  factTagsOpened = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const CASE_IDS = V1_CASES.map((item) => item.id);

const renderWorkspace = (): void => {
  render(<ClinicianWorkspace headingRef={{ current: null }} />);
};

const openCase = (id: string): void => {
  const catalog = screen.getByRole("region", { name: /V1 代表 10 症例/u });
  fireEvent.click(within(catalog).getByRole("button", { name: new RegExp(`^${id}`, "u") }));
};

const goToStep = (step: number): void => {
  const nav = screen.getByRole("navigation", { name: "学習の段階" });
  fireEvent.click(within(nav).getByRole("button", { name: new RegExp(`^${String(step)}\\.`, "u") }));
};

const backToCatalog = (): void => {
  const back = screen.getAllByRole("button", { name: "症例一覧へ戻る" })[0];
  if (back === undefined) {
    throw new Error("no way back to the catalog");
  }
  fireEvent.click(back);
};

/** Opens every closed fact tag (F01…) on screen, each of which shows its fact in place and highlights it in the drawer. */
const openFactTags = (): void => {
  for (const tag of document.querySelectorAll("button.fact-tag--interactive[aria-expanded='false']")) {
    fireEvent.click(tag);
    factTagsOpened += 1;
  }
};

/** Uses every control a step offers (fact drawer and tags, checkboxes, tabs, figures and their sliders, the comparison, topics). */
const exerciseStep = (step: number): void => {
  const drawerToggle = screen.queryByRole("button", { name: /^事実一覧を照合/u });
  if (drawerToggle !== null) {
    fireEvent.click(drawerToggle);
  }
  openFactTags();
  if (step === 2) {
    for (const box of screen.getAllByRole("checkbox").slice(0, 3)) {
      fireEvent.click(box);
    }
  }
  if (step === 3) {
    for (const tab of within(screen.getByRole("tablist", { name: "5 層のレンズ" })).getAllByRole("tab")) {
      fireEvent.click(tab);
      for (const open of screen.queryAllByRole("button", { name: /^模式図を開く/u })) {
        fireEvent.click(open);
      }
      for (const slider of screen.queryAllByRole("slider")) {
        fireEvent.change(slider, { target: { value: slider.getAttribute("max") ?? "0" } });
      }
      openFactTags();
    }
    const compare = screen.getByRole("combobox", { name: "別の層と並べて比較" });
    const option = compare.querySelector("option:not([value=''])")?.getAttribute("value");
    if (option !== null && option !== undefined) {
      fireEvent.change(compare, { target: { value: option } });
    }
  }
  if (step === 4) {
    for (const topic of within(screen.getByRole("group", { name: "論点を選ぶ" })).getAllByRole("button")) {
      fireEvent.click(topic);
      openFactTags();
    }
  }
};

const typingFields = (): Element[] => [
  ...screen.queryAllByRole("textbox"),
  ...document.querySelectorAll("textarea, input[type='text'], input[type='search'], input:not([type]), [contenteditable]"),
];

describe("the figures' spoken readings", () => {
  it.each(ANIMATION_IDS)("never name a drug, a dose, a prescribing step or a certain diagnosis, at any slider setting (%s)", (id) => {
    const definition = ANIMATIONS_BY_ID.get(id);
    if (definition === undefined) {
      throw new Error(`no figure ${id}`);
    }
    const [first, second] = definition.params;
    if (first === undefined || second === undefined) {
      throw new Error(`${id} should have two sliders`);
    }
    let settings = 0;
    for (let a = first.min; a <= first.max; a += first.step) {
      for (let b = second.min; b <= second.max; b += second.step) {
        const reading = describeAnimationState(id, { [first.id]: a, [second.id]: b });
        expect(reading.trim().length, `${id} ${String(a)}/${String(b)}`).toBeGreaterThan(0);
        expect(findClinicalGuardHits(reading), reading).toEqual([]);
        settings += 1;
      }
    }
    expect(settings).toBeGreaterThanOrEqual(16);
  });
});

describe("the whole clinician area (all 10 cases, every step)", () => {
  it("offers no box to type into, stores nothing, and never claims a review that has not happened", () => {
    renderWorkspace();
    const catalog = screen.getByRole("region", { name: /V1 代表 10 症例/u });
    const cards = within(catalog).getAllByRole("listitem");
    expect(cards).toHaveLength(CASE_IDS.length);
    for (const card of cards) {
      expect(card.textContent).toContain("医学レビュー未実施");
    }
    for (const id of CASE_IDS) {
      openCase(id);
      for (let step = 1; step <= 5; step += 1) {
        goToStep(step);
        exerciseStep(step);
        expect(typingFields(), `${id} step ${String(step)}`).toEqual([]);
        expect(document.body.textContent, `${id} step ${String(step)}`).toContain("医学レビュー未実施");
        expect(document.body.textContent, `${id} step ${String(step)}`).not.toMatch(/承認済み|監修済み|レビュー済み/u);
      }
      backToCatalog();
    }
    expect(factTagsOpened).toBeGreaterThan(CASE_IDS.length);
    expect(storageWrites).not.toHaveBeenCalled();
  }, 30_000);

  it("shows every lens with its five fields, an evidence badge, and a competing hypothesis for L3 and L4", () => {
    renderWorkspace();
    let interpretiveCards = 0;
    for (const syntheticCase of V1_CASES) {
      openCase(syntheticCase.id);
      goToStep(3);
      const tabs = within(screen.getByRole("tablist", { name: "5 層のレンズ" })).getAllByRole("tab");
      expect(tabs).toHaveLength(LENS_LAYERS.length);
      LENS_LAYERS.forEach((layer, index) => {
        const tab = tabs[index];
        if (tab === undefined) {
          throw new Error(`no tab for ${layer}`);
        }
        fireEvent.click(tab);
        const panel = screen.getByRole("tabpanel");
        const cards = [...panel.querySelectorAll("article.lens-card")];
        const expected = syntheticCase.lenses.filter((lens) => lens.layer === layer);
        expect(cards, `${syntheticCase.id} ${layer}`).toHaveLength(expected.length);
        for (const card of cards) {
          const label = `${syntheticCase.id} ${layer}`;
          for (const field of ["1. このレンズで見えること", "2. 根拠となる症例事実", "3. 反証条件と次の一問", "4. 決めつけない注意", "5. 証拠水準と出典"]) {
            expect(card.textContent, `${label} ${field}`).toContain(field);
          }
          const badge = card.querySelector(".evidence-badge__code")?.textContent ?? "";
          expect(badge, label).toMatch(/^L[1-4]$/u);
          if (badge === "L3" || badge === "L4") {
            expect(card.textContent, `${label} competing hypothesis`).toContain("競合する代替仮説");
            interpretiveCards += 1;
          }
        }
      });
      backToCatalog();
    }
    expect(interpretiveCards).toBeGreaterThan(10);
  });

  it("connects only consult-and-safety modules at the first priority of every safety-first case", () => {
    renderWorkspace();
    const safetyFirst = V1_CASES.filter((item) => item.safetyFirst);
    expect(safetyFirst.length).toBeGreaterThan(0);
    for (const syntheticCase of safetyFirst) {
      openCase(syntheticCase.id);
      goToStep(5);
      const firstRows = [...document.querySelectorAll(".intervention-row")].filter((row) =>
        row.querySelector(".priority-chip")?.textContent.includes("優先 1"),
      );
      expect(firstRows.length, syntheticCase.id).toBeGreaterThan(0);
      for (const row of firstRows) {
        const tiers = [...row.querySelectorAll(".module-ref__tier")].map((tier) => tier.textContent);
        expect(tiers.length, syntheticCase.id).toBeGreaterThan(0);
        for (const tier of tiers) {
          expect(tier, syntheticCase.id).toContain("TIER_3");
        }
      }
      backToCatalog();
    }
  });
});

describe("the five layer tabs from the keyboard", () => {
  it("move with the arrow keys (wrapping), Home and End, keep one tab in the tab order, and move focus with the selection", () => {
    renderWorkspace();
    openCase("C-01");
    goToStep(3);
    const tablist = screen.getByRole("tablist", { name: "5 層のレンズ" });
    const tabs = within(tablist).getAllByRole("tab");
    const selected = (): HTMLElement => within(tablist).getByRole("tab", { selected: true });
    const press = (key: string): void => {
      fireEvent.keyDown(selected(), { key });
    };
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1, -1, -1, -1]);
    press("ArrowLeft");
    expect(selected()).toBe(tabs[4]);
    expect(document.activeElement).toBe(tabs[4]);
    press("ArrowRight");
    expect(selected()).toBe(tabs[0]);
    press("End");
    expect(selected()).toBe(tabs[4]);
    press("Home");
    expect(selected()).toBe(tabs[0]);
    expect(document.activeElement).toBe(tabs[0]);
    press("ArrowRight");
    expect(selected()).toBe(tabs[1]);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, 0, -1, -1, -1]);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(selected().id);
  });
});
