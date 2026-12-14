// @vitest-environment jsdom
// B-8：絞り込みで 0 件になったとき、何も言わずに空の一覧を出さない。
// 理由（どの組み合わせで 0 件か）と、戻り方（外すボタン）を 1 行で出し、0 件になる選択肢は押す前から薄く見せる。
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PATIENT_TONES } from "../../src/patient/patientData.ts";
import { createEmptyPatientState } from "../../src/patient/store/patientStore.ts";
import { StudioSpace } from "../../src/patient/studio/StudioSpace.tsx";
import { stateChangeStub } from "../support/savedNow.ts";

afterEach(() => {
  cleanup();
});

const renderStudio = (): void => {
  render(
    <StudioSpace
      state={createEmptyPatientState(1_000)}
      toneCopy={PATIENT_TONES.tones.friendly}
      safetyCopy={PATIENT_TONES.safetyLocked}
      onStateChange={stateChangeStub()}
      onOpenSupport={vi.fn()}
    />,
  );
};

const shelfGroup = (): HTMLElement => screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
const themeGroup = (): HTMLElement => screen.getByRole("group", { name: /8 生活テーマ索引/u });
const moduleCards = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>(".module-grid > li > .module-card__btn"));

describe("B-8 スタジオの絞り込みが 0 件のとき", () => {
  it("shows counts for the current combination and marks zero choices before they are pressed", () => {
    renderStudio();
    fireEvent.click(within(shelfGroup()).getByRole("button", { name: /身体・睡眠・栄養の土台/u }));

    // この棚には「気持ち・注意・衝動」の教材がない → 押す前から（0）と薄い見た目
    const emptyTheme = within(themeGroup()).getByRole("button", { name: "気持ち・注意・衝動（0）" });
    expect(emptyTheme.classList.contains("is-empty")).toBe(true);
    const fullTheme = within(themeGroup()).getByRole("button", { name: "体と生活の余力（2）" });
    expect(fullTheme.classList.contains("is-empty")).toBe(false);

    // テーマを選ぶと、棚の件数もその組み合わせの数になる
    fireEvent.click(within(themeGroup()).getByRole("button", { name: /^楽しみ・役割・意味/u }));
    expect(within(shelfGroup()).getByRole("button", { name: "すべて（3）" })).toBeDefined();
    const emptyShelf = within(shelfGroup()).getByRole("button", { name: "身体・睡眠・栄養の土台（0）" });
    // 選んでいる棚は「選択中」の見た目を優先する
    expect(emptyShelf.getAttribute("aria-pressed")).toBe("true");
    expect(emptyShelf.classList.contains("is-empty")).toBe(false);
    expect(within(shelfGroup()).getByRole("button", { name: "治療相談・安全計画（0）" }).classList.contains("is-empty")).toBe(
      true,
    );
  });

  it("says why the list is empty and lets the person drop the theme, then moves focus to the first result", () => {
    renderStudio();
    fireEvent.click(within(shelfGroup()).getByRole("button", { name: /身体・睡眠・栄養の土台/u }));
    const emptyTheme = within(themeGroup()).getByRole("button", { name: "気持ち・注意・衝動（0）" });
    emptyTheme.focus();
    fireEvent.click(emptyTheme);

    const reason = "「身体・睡眠・栄養の土台」の棚には、「気持ち・注意・衝動」の教材がまだありません。";
    expect(screen.getByText(reason)).toBeDefined();
    // 画面に出ない読み上げ用の欄は件数だけ（理由は画面の文で 1 回だけ）
    expect(screen.getByRole("status").textContent).toBe("当てはまる教材は 0 件です。");
    expect(screen.getAllByText(reason)).toHaveLength(1);
    expect(moduleCards()).toHaveLength(0);
    // 閉じた索引でも、いま何で絞っているかが見出しで分かる
    expect(screen.getByText("8 つの生活テーマ索引で絞り込む（いま：気持ち・注意・衝動）")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "テーマを外す" }));
    expect(screen.queryByText(reason)).toBeNull();
    expect(moduleCards()).toHaveLength(2);
    expect(document.activeElement).toBe(moduleCards()[0]);
    expect(screen.getByRole("status").textContent).toBe("当てはまる教材は 2 件です。");
    expect(screen.getByText("8 つの生活テーマ索引で絞り込む（任意）")).toBeDefined();
    // 棚の絞り込みはそのまま
    expect(within(shelfGroup()).getByRole("button", { name: /身体・睡眠・栄養の土台/u }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("can keep the theme and widen to every shelf instead", () => {
    renderStudio();
    fireEvent.click(within(shelfGroup()).getByRole("button", { name: /身体・睡眠・栄養の土台/u }));
    fireEvent.click(within(themeGroup()).getByRole("button", { name: "気持ち・注意・衝動（0）" }));

    fireEvent.click(screen.getByRole("button", { name: "ほかの棚も見る" }));
    expect(moduleCards()).toHaveLength(2);
    expect(document.activeElement).toBe(moduleCards()[0]);
    expect(within(shelfGroup()).getByRole("button", { name: "すべて（2）" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(themeGroup()).getByRole("button", { name: "気持ち・注意・衝動（2）" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });
});
