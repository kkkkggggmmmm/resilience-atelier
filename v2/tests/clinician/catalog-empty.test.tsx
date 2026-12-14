// @vitest-environment jsdom
// B-8：医療者版の症例検索が 0 件のとき、何も言わずに空の一覧を出さない。
// どの条件で 0 件になったかを 1 行で言い、キーワードを消す／絞り込みをすべて外す、の戻り方を出す。
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ClinicianWorkspace } from "../../src/clinician/views/ClinicianWorkspace.tsx";

afterEach(() => {
  cleanup();
});

describe("B-8 医療者版の症例検索が 0 件のとき", () => {
  const searchBox = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>("症例キーワード検索");
  const caseCards = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(".case-card"));

  it("names every active condition in one line and offers to clear the keyword", () => {
    render(<ClinicianWorkspace headingRef={{ current: null }} />);
    expect(caseCards()).toHaveLength(10);

    fireEvent.click(screen.getByRole("button", { name: /^V1b（/u }));
    fireEvent.change(searchBox(), { target: { value: "  存在しない語  " } });

    const reason = "V1b・キーワード「存在しない語」に当てはまる症例はありません。";
    expect(screen.getByText(reason)).toBeDefined();
    expect(screen.getByRole("status").textContent).toBe("当てはまる症例は 0 件です。");
    expect(screen.getAllByText(reason)).toHaveLength(1);
    expect(caseCards()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "キーワードを消す" }));
    expect(searchBox().value).toBe("");
    expect(document.activeElement).toBe(searchBox());
    expect(screen.queryByText(reason)).toBeNull();
    // V1b の絞り込みは残る
    expect(caseCards()).toHaveLength(5);
    expect(screen.getByRole("status").textContent).toBe("当てはまる症例は 5 件です。");
  });

  it("can clear every filter at once", () => {
    render(<ClinicianWorkspace headingRef={{ current: null }} />);
    fireEvent.click(screen.getByRole("button", { name: /^安全・基準軸最優先（/u }));
    fireEvent.click(within(screen.getByRole("group", { name: "主要層で絞り込み" })).getByRole("button", { name: "第5層" }));
    fireEvent.change(searchBox(), { target: { value: "存在しない語" } });

    expect(
      screen.getByText("安全・基準軸最優先・主要層「第5層」・キーワード「存在しない語」に当てはまる症例はありません。"),
    ).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "絞り込みをすべて外す" }));
    expect(caseCards()).toHaveLength(10);
    expect(searchBox().value).toBe("");
    expect(document.activeElement).toBe(searchBox());
    expect(screen.getByRole("button", { name: /^すべて（10）/u }).getAttribute("aria-pressed")).toBe("true");
  });
});
