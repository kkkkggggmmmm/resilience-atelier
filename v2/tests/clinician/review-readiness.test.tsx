// @vitest-environment jsdom
// 段3（B-14）: 医療者版を独立した医学レビューに出す前にそろえた点が、崩れないことを確かめる。
// - 鑑別は「可能性」なので、札は「観察事実」ではなく「事実から挙がる」（全 10 症例）
// - 「この症例には当てはめない例」として置いた図（C-10 の煙探知器）は、入口と図の頭の両方で、そう分かる
// - 医学レビューの札・一覧の 1 文は、固定の文字ではなくデータ（reviewStatus）から出る
// - レビューに渡す文書 2 点の図解の名前と確認範囲の件数が、データと一致し、言い過ぎがない
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CONTRAST_DIAGRAM_NOTE, MechanismDiagram } from "../../src/clinician/animations/MechanismDiagram.tsx";
import { ANIMATIONS_BY_ID, EVIDENCE_SOURCES_BY_ID, V1_CASES } from "../../src/clinician/clinicianData.ts";
import { type AnimationId, type ContentReviewStatus, LENS_LAYERS, type SyntheticCase } from "../../src/clinician/model/caseTypes.ts";
import { medicalReviewLabel, reviewSummaryText } from "../../src/clinician/model/reviewLabel.ts";
import { BASELINE_GROUPS, BaselineCard } from "../../src/clinician/views/BaselineCard.tsx";
import { CaseStudyView, type StudyStep } from "../../src/clinician/views/CaseStudyView.tsx";
import { ClinicianWorkspace } from "../../src/clinician/views/ClinicianWorkspace.tsx";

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

const renderCase = (syntheticCase: SyntheticCase, initialStep: StudyStep) =>
  render(<CaseStudyView syntheticCase={syntheticCase} headingRef={{ current: null }} onBackToList={() => undefined} initialStep={initialStep} />);

const animationTitle = (id: AnimationId): string => {
  const def = ANIMATIONS_BY_ID.get(id);
  if (def === undefined) {
    throw new Error(`missing animation ${id}`);
  }
  return def.title;
};

const NOT_RUN: ContentReviewStatus = { medicalReview: "NOT_RUN", readerCheck: "NOT_RUN" };
const APPROVED: ContentReviewStatus = {
  medicalReview: "APPROVED",
  readerCheck: "OBSERVED",
  medicalReviewRecord: { reviewedOn: "2027-01-15", reviewerRole: "独立精神科専門医" },
  readerCheckRecord: { observedOn: "2027-01-20", participants: "医療者 5 名" },
};

describe("基準軸の札（B-14-1）", () => {
  it("labels observed differentials as「事実から挙がる」, never as「観察事実」, in all 10 cases", () => {
    expect(BASELINE_GROUPS.find((group) => group.key === "differentials")?.observedLabel).toBe("事実から挙がる");
    let observedDifferentials = 0;
    for (const syntheticCase of V1_CASES) {
      const { unmount } = render(
        <BaselineCard baseline={syntheticCase.baseline} facts={syntheticCase.facts} safetyFirst={syntheticCase.safetyFirst} />,
      );
      const pillsUnder = (label: string): string[] => {
        const group = screen.getByRole("heading", { level: 3, name: label }).closest(".baseline-group");
        if (group === null) {
          throw new Error(`${syntheticCase.id}: missing group ${label}`);
        }
        return [...group.querySelectorAll(".status-pill")].map((pill) => pill.textContent);
      };

      const differentials = pillsUnder("医学的鑑別");
      const expected = syntheticCase.baseline.differentials.filter((item) => item.status === "observed").length;
      expect(differentials, syntheticCase.id).not.toContain("観察事実");
      expect(differentials.filter((text) => text === "事実から挙がる"), syntheticCase.id).toHaveLength(expected);
      observedDifferentials += expected;

      // 症候・経過・安全の「観察事実」はそのまま（鑑別だけを言い換える）
      for (const [label, key] of [
        ["症候・精神病理", "symptoms"],
        ["縦断経過・病相", "course"],
        ["安全確保", "safety"],
      ] as const) {
        const observed = syntheticCase.baseline[key].filter((item) => item.status === "observed").length;
        expect(pillsUnder(label).filter((text) => text === "観察事実"), `${syntheticCase.id} ${label}`).toHaveLength(observed);
      }
      unmount();
    }
    // 空振りでないこと（直す前は 7 症例・10 項目の鑑別に「観察事実」と出ていた）
    expect(observedDifferentials).toBeGreaterThan(0);
  });
});

describe("当てはめない例の図（B-14-2・C-10 の煙探知器）", () => {
  it("shows the C-10 smoke detector only as a contrast example, with a note at the entrance and at the head of the figure", () => {
    renderCase(caseById("C-10"), "lenses");
    const tabs = within(screen.getByRole("tablist", { name: /5 層のレンズ/u })).getAllByRole("tab");
    const l5Tab = tabs[LENS_LAYERS.indexOf("L5_evolution_ecology")];
    if (l5Tab === undefined) {
      throw new Error("missing L5 tab");
    }
    fireEvent.click(l5Tab);
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByRole("heading", { level: 3 }).textContent).toContain("第5層");

    // 入口：説明の一文が先にあり、ボタンの説明（aria-describedby）としても読み上げられる
    const entrance = within(panel).getByRole("button", { name: "当てはめない例として模式図を開く：煙探知器の原理" });
    const noteId = entrance.getAttribute("aria-describedby");
    expect(noteId).not.toBeNull();
    const note = document.getElementById(noteId ?? "");
    expect(note?.textContent).toBe("この症例には当てはめない例として置いた図です（理由は「4. 決めつけない注意」）。");
    expect(within(panel).queryByRole("button", { name: /^模式図を開く/u })).toBeNull();

    // 図の頭：同じことを図の中でも先に言う
    fireEvent.click(entrance);
    expect(within(panel).getByRole("button", { name: "当てはめない例の模式図を閉じる：煙探知器の原理" })).toBeDefined();
    const figureHeading = within(panel).getByRole("heading", { level: 5, name: "煙探知器の原理" });
    const card = figureHeading.closest("article");
    expect(card?.classList.contains("diagram-card--contrast")).toBe(true);
    expect(card?.textContent).toContain(CONTRAST_DIAGRAM_NOTE);

    // 5 層俯瞰マップ：第5層は「模式図あり」ではなく「当てはめない例の図あり」
    const matrix = screen.getByRole("region", { name: "5 層の見立て俯瞰マップ" });
    expect(matrix.textContent).toContain("当てはめない例の図あり");
  });

  it.each(V1_CASES.map((item) => item.id))("%s: every lens shows exactly its applied and contrast figure entrances", (id) => {
    const syntheticCase = caseById(id);
    renderCase(syntheticCase, "lenses");
    const tabs = within(screen.getByRole("tablist", { name: /5 層のレンズ/u })).getAllByRole("tab");
    LENS_LAYERS.forEach((layer, index) => {
      const tab = tabs[index];
      if (tab === undefined) {
        throw new Error(`${id}: missing tab ${layer}`);
      }
      fireEvent.click(tab);
      const panel = screen.getByRole("tabpanel");
      const lenses = syntheticCase.lenses.filter((lens) => lens.layer === layer);
      const applied = lenses.flatMap((lens) => lens.animationIds ?? []).map((animId) => `模式図を開く：${animationTitle(animId)}`);
      const contrast = lenses
        .flatMap((lens) => lens.contrastAnimationIds ?? [])
        .map((animId) => `当てはめない例として模式図を開く：${animationTitle(animId)}`);
      const names = (pattern: RegExp): string[] =>
        within(panel)
          .queryAllByRole("button", { name: pattern })
          .map((button) => button.textContent);
      expect(names(/^模式図を開く：/u), `${id} ${layer}`).toEqual(applied);
      expect(names(/^当てはめない例として模式図を開く：/u), `${id} ${layer}`).toEqual(contrast);
    });
    expect(document.body.textContent.includes("当てはめない例")).toBe(
      syntheticCase.lenses.some((lens) => (lens.contrastAnimationIds?.length ?? 0) > 0),
    );
  });
});

describe("医学レビューの札はデータから出す（B-14-5）", () => {
  it("names each review state without inventing a date", () => {
    expect(medicalReviewLabel(NOT_RUN)).toBe("医学レビュー未実施");
    expect(medicalReviewLabel({ medicalReview: "IN_REVIEW", readerCheck: "NOT_RUN" })).toBe("医学レビュー中");
    expect(medicalReviewLabel(APPROVED)).toBe("医学レビュー済み（2027-01-15・独立精神科専門医）");
    expect(medicalReviewLabel({ medicalReview: "APPROVED", readerCheck: "NOT_RUN" })).toBe("医学レビュー済み");
  });

  it("counts the catalog summary from the data, and says plainly that nothing has been reviewed yet", () => {
    expect(reviewSummaryText([NOT_RUN, NOT_RUN])).toBe("全 2 症例とも、独立した精神科専門医による医学レビューと読者観察は未実施です。");
    expect(reviewSummaryText([APPROVED, { medicalReview: "IN_REVIEW", readerCheck: "NOT_RUN" }, NOT_RUN])).toBe(
      "全 3 症例のうち、医学レビュー：済み 1・レビュー中 1・未実施 1／読者観察：実施済み 1・未実施 2。",
    );

    render(<ClinicianWorkspace headingRef={{ current: null }} />);
    const catalog = screen.getByRole("region", { name: /V1 代表 10 症例/u });
    expect(catalog.textContent).toContain(reviewSummaryText(V1_CASES.map((item) => item.reviewStatus)));
    // 今のデータは全件未実施（偽の「済み」を出さない）
    expect(catalog.textContent).toContain("全 10 症例とも、独立した精神科専門医による医学レビューと読者観察は未実施です。");
  });

  it("changes the case chip and the fixed-debate badge when the data changes", () => {
    const approvedCase: SyntheticCase = { ...caseById("C-01"), reviewStatus: APPROVED };
    const { unmount } = renderCase(approvedCase, "conference");
    expect(document.body.textContent).toContain("医学レビュー済み（2027-01-15・独立精神科専門医）（完全合成症例）");
    expect(document.body.textContent).toContain("固定ディベート（医学レビュー済み（2027-01-15・独立精神科専門医））");
    expect(document.body.textContent).not.toContain("医学レビュー未実施（完全合成症例）");
    unmount();

    renderCase(caseById("C-01"), "conference");
    expect(document.body.textContent).toContain("医学レビュー未実施（完全合成症例）");
    expect(document.body.textContent).toContain("固定ディベート（医学レビュー未実施）");
  });

  it("labels a figure under review as such", () => {
    const def = ANIMATIONS_BY_ID.get("anim-avoidance-loop");
    if (def === undefined) {
      throw new Error("missing animation");
    }
    const { container } = render(
      <MechanismDiagram definition={{ ...def, reviewStatus: { medicalReview: "IN_REVIEW", readerCheck: "NOT_RUN" } }} reducedMotion={false} />,
    );
    expect(container.textContent).toContain("医学レビュー中");
    expect(container.textContent).not.toContain("医学レビュー未実施");
    expect(container.querySelector(".diagram-card--contrast")).toBeNull();
  });
});

describe("レビューに渡す文書 2 点（B-14-3・B-14-4）", () => {
  const DOCS = ["MEDICAL_REVIEW_CHECKLIST_V1.md", "review-kit/CLINICIAN_REVIEW_SHEET_TEMPLATE.md"] as const;
  // jsdom の URL ではファイルの場所を組み立てられないので、このファイルの場所から道筋を作る
  const docsDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "docs");
  const readDoc = (name: string): string => readFileSync(join(docsDir, name), "utf8");

  it.each(DOCS)("%s names every figure exactly as the screen does", (name) => {
    const lines = readDoc(name).split("\n");
    for (const [id, def] of ANIMATIONS_BY_ID) {
      const row = lines.find((line) => line.startsWith(`| \`${id}\` |`));
      expect(row, `${name}: no row for ${id}`).toBeDefined();
      expect(row?.split("|")[2]?.trim(), `${name}: ${id}`).toBe(def.title);
    }
  });

  it.each(DOCS)("%s states how far each source was checked, with counts that match sources.json", (name) => {
    const scopes = [...EVIDENCE_SOURCES_BY_ID.values()].map((source) => source.checkScope);
    const count = (prefix: string): number => scopes.filter((scope) => scope.startsWith(prefix)).length;
    const breakdown = [
      ["PubMed の書誌と抄録まで", count("PubMed の書誌情報と抄録を確認")],
      ["PubMed の書誌のみで抄録なし", count("PubMed の書誌情報を確認（抄録なし）")],
      ["NICE の公開・概要ページで書誌と対象範囲", count("NICE の")],
      ["学会のページと PDF の表紙・序文など", count("学会")],
      ["DOI の書誌記録", count("DOI の書誌記録")],
      ["厚生労働省の公開ページと指針", count("厚生労働省の")],
      ["WHO の ICD-11 閲覧ページ", count("WHO の ICD-11")],
    ] as const;
    // どの出典も、どれか 1 つの区分に入る
    expect(breakdown.reduce((sum, [, n]) => sum + n, 0)).toBe(scopes.length);

    const text = readDoc(name);
    for (const [label, n] of breakdown) {
      expect(text, `${name}: ${label}`).toContain(`${label} ${String(n)} 件`);
    }
    for (const overclaim of ["書誌・抄録照合済み", "抄録照合まで完了"]) {
      expect(text).not.toContain(overclaim);
    }
  });
});
