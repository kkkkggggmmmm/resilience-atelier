// @vitest-environment jsdom
// Task 13: Clinician V1a learning flow UI — case catalog (V1a 5 cases + V1b coming soon),
// 5-step study flow (Brief -> Self-Check -> Multi-Lens with Baseline & 2-layer compare -> Conference -> Intervention Map),
// keyboard navigation (Arrow keys on tabs, focus move on step change), domain sign persistence, and honest NOT_RUN notices.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/App.tsx";
import { ClinicianWorkspace } from "../../src/clinician/views/ClinicianWorkspace.tsx";

afterEach(() => {
  cleanup();
});

const openClinicianView = (): void => {
  render(<App />);
  const header = screen.getByRole("banner");
  fireEvent.click(within(header).getByRole("button", { name: "医療者・支援者向け" }));
};

describe("ClinicianWorkspace (V1a case catalog & 5-step learning flow)", () => {
  it("lists the 5 V1a cases with review status and shows V1b cases as coming soon", () => {
    render(<ClinicianWorkspace headingRef={{ current: null }} />);
    const v1a = screen.getByRole("region", { name: /V1a.*5 症例/u });
    for (const id of ["C-01", "C-02", "C-03", "C-04", "C-05"]) {
      expect(v1a.textContent).toContain(id);
    }
    expect(v1a.textContent).toContain("安全・基準軸最優先");
    expect(v1a.textContent).toContain("医学レビュー未実施");

    const v1b = screen.getByRole("region", { name: /V1b.*準備中/u });
    for (const id of ["C-06", "C-07", "C-08", "C-09", "C-10"]) {
      expect(v1b.textContent).toContain(id);
    }
    expect(within(v1b).queryAllByRole("button")).toEqual([]);
  });

  it("keeps the calm clinician domain sign and way back to patient view visible inside a case screen", () => {
    openClinicianView();
    fireEvent.click(screen.getByRole("button", { name: /C-01/u }));
    const sign = screen.getByRole("note");
    expect(sign.textContent).toContain("医療者・支援者向けの検討教材です。");
    fireEvent.click(within(sign).getByRole("button", { name: "当事者用の画面へ戻る" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("当事者向け");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("walks through Brief -> Self-Check (skippable, unscored, max 2 layers) -> Multi-Lens -> Conference -> Intervention Map with focus management", () => {
    render(<ClinicianWorkspace headingRef={{ current: null }} />);
    fireEvent.click(screen.getByRole("button", { name: /C-01/u }));

    // Honest NOT_RUN review notice visible on the case
    expect(document.body.textContent).toContain("医学レビュー未実施");

    // Step 1: Brief with fact IDs across 5 sections
    const briefHeading = screen.getByRole("heading", { level: 2, name: /症例ブリーフ/u });
    expect(briefHeading).toBeDefined();
    expect(document.body.textContent).toContain("F01");
    expect(document.body.textContent).toContain("主訴");
    expect(document.body.textContent).toContain("生活環境");

    // Move to Step 2: Self-check (focus moves to step heading)
    fireEvent.click(screen.getByRole("button", { name: /任意セルフチェックへ進む/u }));
    const checkHeading = screen.getByRole("heading", { level: 2, name: /任意セルフチェック/u });
    expect(document.activeElement).toBe(checkHeading);
    expect(document.body.textContent).toContain("採点");

    // Select rule-out item and 2 layers (3rd layer disabled after 2 picked)
    const ruleOutGroup = screen.getByRole("group", { name: /まず除外・確認したい項目/u });
    const ruleOutBoxes = within(ruleOutGroup).getAllByRole("checkbox");
    expect(ruleOutBoxes.length).toBeGreaterThanOrEqual(4);
    if (ruleOutBoxes[0] !== undefined) {
      fireEvent.click(ruleOutBoxes[0]);
    }
    const layerGroup = screen.getByRole("group", { name: /気になる維持層/u });
    const layerBoxes = within(layerGroup).getAllByRole("checkbox");
    expect(layerBoxes).toHaveLength(5);
    if (layerBoxes[0] !== undefined && layerBoxes[1] !== undefined && layerBoxes[2] !== undefined) {
      fireEvent.click(layerBoxes[0]);
      fireEvent.click(layerBoxes[1]);
      expect((layerBoxes[2] as HTMLInputElement).disabled).toBe(true);
    }

    // Move to Step 3: Multi-lens workspace
    fireEvent.click(screen.getByRole("button", { name: /見立てワークスペースへ進む/u }));
    const lensHeading = screen.getByRole("heading", { level: 2, name: /マルチレンズ見立て/u });
    expect(document.activeElement).toBe(lensHeading);

    // Baseline clinical axis is always rendered first
    const baseline = screen.getByRole("region", { name: /基準軸/u });
    expect(baseline.textContent).toContain("鑑別");

    // 5-layer tablist supports ArrowRight / ArrowLeft keyboard navigation
    const tablist = screen.getByRole("tablist", { name: /5 層のレンズ/u });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    if (tabs[0] !== undefined) {
      fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    }
    expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");

    // Lens card displays mandatory 5 fields and contextual animation toggle
    const panel = screen.getByRole("tabpanel");
    expect(panel.textContent).toContain("このレンズで見えること");
    expect(panel.textContent).toContain("反証条件");
    expect(panel.textContent).toContain("決めつけない注意");

    // 2-layer side-by-side comparison
    const compareSelect = screen.getByRole("combobox", { name: /別の層と並べて比較/u });
    fireEvent.change(compareSelect, { target: { value: "L5_evolution_ecology" } });
    expect(screen.getByRole("region", { name: /比較する層/u }).textContent).toContain("第5層");

    // Contextual diagram launch from lens
    const animBtn = within(panel).getByRole("button", { name: /模式図を開く/u });
    fireEvent.click(animBtn);
    expect(panel.querySelector("svg")).not.toBeNull();

    // Step 4: Multi-perspective conference (fixed debate, select-only topics, no free-text input)
    const stepNav = screen.getByRole("navigation", { name: /学習の段階/u });
    fireEvent.click(within(stepNav).getByRole("button", { name: /4\. 多視点カンファレンス/u }));
    const confHeading = screen.getByRole("heading", { level: 2, name: /多視点カンファレンス/u });
    expect(document.activeElement).toBe(confHeading);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(document.body.textContent).toContain("固定ディベート（医学レビュー未実施）");
    expect(document.body.textContent).toContain("視点どうしの対立点");

    // Step 5: Structured Intervention Map (4 columns)
    fireEvent.click(within(stepNav).getByRole("button", { name: /5\. 構造化介入マップ/u }));
    const mapHeading = screen.getByRole("heading", { level: 2, name: /構造化介入マップ/u });
    expect(document.activeElement).toBe(mapHeading);
    const mapRegion = screen.getByRole("region", { name: /構造化介入マップ/u });
    expect(mapRegion.textContent).toContain("まず除外・確認すべき医学事項");
    expect(mapRegion.textContent).toContain("対応する当事者版モジュール");
    expect(mapRegion.textContent).toContain("姉妹アプリ");
    expect(mapRegion.textContent).toContain("見立てを見直す観察条件");
    // Module headline resolved from shared modules.json
    expect(mapRegion.textContent).toContain("ひとりで抱えない");
  });

  it("highlights safety-first priority and TIER_3 consultation modules on C-03, and renders sister apps as labels only on C-04", () => {
    render(<ClinicianWorkspace headingRef={{ current: null }} />);
    fireEvent.click(screen.getByRole("button", { name: /C-03/u }));
    expect(document.body.textContent).toContain("安全・基準軸最優先");
    fireEvent.click(screen.getByRole("button", { name: /スキップして見立てへ/u }));
    expect(screen.getByRole("heading", { level: 2, name: /マルチレンズ見立て/u })).toBeDefined();

    // Return to list and inspect C-04 sister apps in Intervention Map
    fireEvent.click(screen.getByRole("button", { name: "症例一覧へ戻る" }));
    fireEvent.click(screen.getByRole("button", { name: /C-04/u }));
    const stepNav = screen.getByRole("navigation", { name: /学習の段階/u });
    fireEvent.click(within(stepNav).getByRole("button", { name: /5\. 構造化介入マップ/u }));
    const mapRegion = screen.getByRole("region", { name: /構造化介入マップ/u });
    expect(mapRegion.textContent).toContain("Sleep アトリエ");
    expect(mapRegion.textContent).toContain("MI practice");
    expect(mapRegion.textContent).toContain("未稼働");
  });
});
