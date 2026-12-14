// @vitest-environment jsdom
// 段3（C-5）: 医療者版の見出しの段と、1 文字キーの近道（WCAG 2.1.4）。
// - どの段階でも、事実照合・模式図・2 層比較を開いても、見出しの段が飛ばない（h1 → h3 のような飛び越しがない）
// - 1 文字キーの近道（1〜5・F・[ ]）は既定で使えるが、画面の中で切れる。切ると案内も消える
// - ブリーフでは F は何もしない（見えないところで照合欄が開いたままにならない）
// - 入／切は外枠（shell）が端末に覚えておく。医療者版のコードは保存領域に触れない
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { App } from "../../src/App.tsx";
import { V1_CASES } from "../../src/clinician/clinicianData.ts";
import { type SyntheticCase } from "../../src/clinician/model/caseTypes.ts";
import { CaseStudyView, type StudyStep } from "../../src/clinician/views/CaseStudyView.tsx";
import { ClinicianWorkspace } from "../../src/clinician/views/ClinicianWorkspace.tsx";

const KEY_SHORTCUTS_STORAGE_KEY = "atelier-v2-clinician-key-shortcuts";
const STEPS: readonly StudyStep[] = ["brief", "self-check", "lenses", "conference", "intervention"];

afterEach(() => {
  cleanup();
});

const caseById = (id: string): SyntheticCase => {
  const found = V1_CASES.find((item) => item.id === id);
  if (found === undefined) {
    throw new Error(`missing case ${id}`);
  }
  return found;
};

const renderCase = (syntheticCase: SyntheticCase, initialStep: StudyStep = "brief") =>
  render(<CaseStudyView syntheticCase={syntheticCase} headingRef={{ current: null }} onBackToList={() => undefined} initialStep={initialStep} />);

/** 見出しを文書の順に並べ、前の見出しより 2 段以上深くなる所（飛び越し）を返す。 */
const headingJumps = (root: ParentNode): string[] => {
  const levels = [...root.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((heading) => Number(heading.tagName.slice(1)));
  return levels.flatMap((level, index) => {
    const previous = levels[index - 1];
    return previous !== undefined && level > previous + 1 ? [`h${String(previous)}→h${String(level)}`] : [];
  });
};

const factDrawer = () => screen.queryByRole("region", { name: "症例事実のクイック照合" });
const stepHeading = (): string => screen.getByRole("heading", { level: 2, name: /^[1-5]\. /u }).textContent;
const shortcutToggle = (): HTMLInputElement => screen.getByRole<HTMLInputElement>("checkbox", { name: /1 文字キーの近道を使う/u });

describe("見出しの段（C-5）", () => {
  it("never skips a level on the case catalog", () => {
    const { container } = render(<ClinicianWorkspace headingRef={{ current: null }} />);
    expect(headingJumps(container)).toEqual([]);
  });

  it.each(V1_CASES.map((item) => item.id))("%s: never skips a level in any step, with the fact drawer, a figure and the 2-layer compare open", (id) => {
    const syntheticCase = caseById(id);
    for (const step of STEPS) {
      const { container, unmount } = renderCase(syntheticCase, step);
      expect(headingJumps(container), `${id} ${step}`).toEqual([]);
      expect(container.querySelector("h1")?.textContent).toBe(syntheticCase.workingTitle);

      if (step !== "brief") {
        fireEvent.click(screen.getByRole("button", { name: /事実一覧を照合/u }));
        expect(factDrawer(), `${id} ${step}`).not.toBeNull();
        expect(headingJumps(container), `${id} ${step} + drawer`).toEqual([]);
      }

      if (step === "lenses") {
        const panel = screen.getByRole("tabpanel");
        const figureButton = within(panel).queryAllByRole("button", { name: /模式図を開く：/u })[0];
        if (figureButton !== undefined) {
          fireEvent.click(figureButton);
          expect(container.querySelector("h5"), `${id} figure`).not.toBeNull();
          expect(headingJumps(container), `${id} lenses + figure`).toEqual([]);
        }
        fireEvent.change(screen.getByRole("combobox", { name: /別の層と並べて比較/u }), { target: { value: "L5_evolution_ecology" } });
        expect(headingJumps(container), `${id} lenses + compare`).toEqual([]);
      }
      unmount();
    }
  });

  it("puts the baseline card and the fact drawer one level under the case title", () => {
    renderCase(caseById("C-01"), "lenses");
    fireEvent.click(screen.getByRole("button", { name: /事実一覧を照合/u }));
    expect(screen.getByRole("heading", { level: 2, name: "基準軸：症候・経過・鑑別・安全" })).toBeDefined();
    expect(screen.getByRole("heading", { level: 2, name: /症例事実クイック照合/u })).toBeDefined();
    expect(screen.getByRole("heading", { level: 3, name: "医学的鑑別" })).toBeDefined();
    // 照合欄の一覧はスクロールするので、キーボードで届き、名前で分かる
    const list = screen.getByRole("list", { name: /症例事実の一覧/u });
    expect(list.tabIndex).toBe(0);
  });
});

describe("1 文字キーの近道（C-5・WCAG 2.1.4）", () => {
  it("is on by default, and F on the brief does nothing (the drawer does not appear later on step 2)", () => {
    renderCase(caseById("C-01"));
    expect(shortcutToggle().checked).toBe(true);
    expect(document.body.textContent).toContain("キーボードの 1〜5 で段階を移動できます。");
    expect(document.body.textContent).not.toContain("F で事実照合");

    fireEvent.keyDown(window, { key: "f" });
    expect(factDrawer()).toBeNull();
    fireEvent.keyDown(window, { key: "2" });
    expect(stepHeading()).toContain("2. 任意セルフチェック");
    expect(factDrawer()).toBeNull();

    // 2 段からは F で開閉でき、ボタンにも F の案内が付く
    expect(screen.getByRole("button", { name: /^事実一覧を照合（全 \d+ 件・F）$/u })).toBeDefined();
    fireEvent.keyDown(window, { key: "F" });
    expect(factDrawer()).not.toBeNull();
    fireEvent.keyDown(window, { key: "f" });
    expect(factDrawer()).toBeNull();

    fireEvent.keyDown(window, { key: "]" });
    expect(stepHeading()).toContain("3. マルチレンズ見立て");
    fireEvent.keyDown(window, { key: "[" });
    expect(stepHeading()).toContain("2. 任意セルフチェック");
  });

  it("can be turned off on the screen: 1–5, F and [ ] stop working, and their hints disappear", () => {
    renderCase(caseById("C-01"), "lenses");
    fireEvent.click(shortcutToggle());
    expect(shortcutToggle().checked).toBe(false);
    expect(screen.getByRole("button", { name: /^事実一覧を照合（全 \d+ 件）$/u })).toBeDefined();

    for (const key of ["4", "1", "]", "[", "f", "F"]) {
      fireEvent.keyDown(window, { key });
      expect(stepHeading(), key).toContain("3. マルチレンズ見立て");
      expect(factDrawer(), key).toBeNull();
    }

    // ブリーフの案内からも、キーの話が消える
    fireEvent.click(within(screen.getByRole("navigation", { name: /学習の段階/u })).getByRole("button", { name: /1\. 症例ブリーフ/u }));
    expect(document.body.textContent).not.toContain("キーボードの 1〜5");

    // 使うに戻すと、また効く
    fireEvent.click(shortcutToggle());
    fireEvent.keyDown(window, { key: "4" });
    expect(stepHeading()).toContain("4. 多視点カンファレンス");
  });

  it("ignores keys typed into a form control", () => {
    renderCase(caseById("C-01"), "lenses");
    const select = screen.getByRole("combobox", { name: /別の層と並べて比較/u });
    fireEvent.keyDown(select, { key: "4" });
    expect(stepHeading()).toContain("3. マルチレンズ見立て");
  });
});

describe("近道の入／切は外枠（shell）が端末に覚えておく", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, "", "#pocket");
  });

  const openCaseInApp = async (): Promise<HTMLInputElement> => {
    render(<App />);
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "医療者・支援者向け" }));
    fireEvent.click(await screen.findByRole("button", { name: /C-01/u }));
    return shortcutToggle();
  };

  it("keeps the choice when the screen is opened again, and forgets it when shortcuts are turned back on", async () => {
    let toggle = await openCaseInApp();
    expect(toggle.checked).toBe(true);
    expect(window.localStorage.getItem(KEY_SHORTCUTS_STORAGE_KEY)).toBeNull();

    fireEvent.click(toggle);
    expect(window.localStorage.getItem(KEY_SHORTCUTS_STORAGE_KEY)).toBe("off");

    cleanup();
    window.history.replaceState(null, "", "#pocket");
    toggle = await openCaseInApp();
    expect(toggle.checked).toBe(false);
    fireEvent.keyDown(window, { key: "2" });
    expect(stepHeading()).toContain("1. 症例ブリーフ");

    fireEvent.click(toggle);
    expect(window.localStorage.getItem(KEY_SHORTCUTS_STORAGE_KEY)).toBeNull();
    fireEvent.keyDown(window, { key: "2" });
    expect(stepHeading()).toContain("2. 任意セルフチェック");
  });
});
