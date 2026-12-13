// @vitest-environment jsdom
// 段 2・B-3／B-4：開いてすぐ最初の一手に届く。ページを短くし、同じ説明を何度も出さない。
// - ページの説明と「医学の確認は、まだ」は、1 行の折りたたみにまとめる（閉じていても「まだ」は読める）。
// - 「5 つの棚」の一覧は、ポケットにだけ出す。
// - 教材のページは「どんなときに役立つか」「手元に残せる一文」を先に見せ、図・場面・音・言い換え・条件ミックスはたたむ。
// - 音のガイドをたたんだら、見えないまま案内が続かないように止める。
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/App.tsx";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/#pocket");
});

function openAt(hash: string): void {
  window.history.replaceState(null, "", `/${hash}`);
  render(<App />);
}

function folds(): HTMLDetailsElement[] {
  return [...document.querySelectorAll<HTMLDetailsElement>("details.module-fold")];
}

function foldTitled(title: string): HTMLDetailsElement {
  const found = folds().find((fold) => fold.querySelector(".module-fold__title")?.textContent === title);
  if (found === undefined) {
    throw new Error(`たたみ「${title}」が見つかりません`);
  }
  return found;
}

describe("B-3/B-4 the first screen and the length of each page", () => {
  it("folds the page description into one line that still says the medical check has not been done", () => {
    openAt("#pocket");
    const disclosure = document.querySelector<HTMLDetailsElement>(".patient-review-disclosure");
    expect(disclosure).not.toBeNull();
    expect(disclosure?.open).toBe(false);
    expect(disclosure?.querySelector("summary")?.textContent).toBe("このページについて（医学の確認は、まだです）");
    // 説明文は、折りたたみの外に単独で出さない
    expect(document.querySelector(".page-head > .lead")).toBeNull();
  });

  it("shows the five-shelves overview only under the pocket, not on the studio or the shelf", () => {
    openAt("#pocket");
    expect(screen.getByRole("list", { name: "アトリエの 5 つの棚" })).toBeDefined();
    cleanup();
    openAt("#studio");
    expect(screen.queryByRole("list", { name: "アトリエの 5 つの棚" })).toBeNull();
    cleanup();
    openAt("#shelf");
    expect(screen.queryByRole("list", { name: "アトリエの 5 つの棚" })).toBeNull();
  });

  it("puts the starter cards right under the pocket heading, labelled as samples without an extra line", () => {
    openAt("#pocket");
    const starters = screen.getByRole("list", { name: "見本（そのまま使えます）" });
    const cards = within(starters).getAllByRole("listitem");
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      expect(card.querySelector(".pocket-item__legend")?.textContent).toBe("見本");
      expect(within(card).getByRole("button", { name: "ポケットへ残す" })).toBeDefined();
    }
    // 支援先への道は、ポケットの下にいつも 1 行ある（上の帯はなくした）
    const supportLine = document.querySelector(".pocket-support-line");
    expect(supportLine?.textContent).toContain("つらさが強いときは、ひとりで抱えずに");
    expect(within(supportLine as HTMLElement).getByRole("button", { name: "支援先（119・110）" })).toBeDefined();
  });

  it("shows what helps and the line to keep first on a module page, and folds the rest by name", () => {
    openAt("#studio/mod-pause-reply");
    const keepHeading = screen.getByRole("heading", { level: 3, name: "2. 手元に残せる一文" });
    const moreHeading = screen.getByRole("heading", { level: 3, name: "3. もう少し知りたいときに" });
    // 「手元に残せる一文」が、たたんだ欄より先に来る
    expect(keepHeading.compareDocumentPosition(moreHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const titles = folds().map((fold) => fold.querySelector(".module-fold__title")?.textContent);
    expect(titles).toEqual(["場面で見る（字幕と 3 コマの静止画）", "自分の言い方に整える（試作）", "条件ミックス"]);
    for (const fold of folds()) {
      expect(fold.open).toBe(false);
      expect(keepHeading.compareDocumentPosition(fold) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // 閉じていても、中身が何かは補足の 1 行で分かる
    expect(foldTitled("場面で見る（字幕と 3 コマの静止画）").querySelector(".module-fold__hint")?.textContent).not.toBe("");
    // 3 行の要約（音や動きのない代わり）は、たたまずに見せる
    expect(document.querySelector(".media-fallback-summary")?.closest("details")).toBeNull();
  });

  it("stops the breathing guide when its fold is closed, so it does not keep running out of sight", () => {
    openAt("#studio/mod-make-rest");
    const soundFold = foldTitled("音のガイド（はじめは無音）");
    soundFold.open = true;
    fireEvent(soundFold, new Event("toggle"));
    fireEvent.click(within(soundFold).getByRole("button", { name: "手順ガイドを始める（自動再生なし）" }));
    expect(within(soundFold).getByRole("button", { name: "ガイドを止める" })).toBeDefined();

    soundFold.open = false;
    fireEvent(soundFold, new Event("toggle"));
    expect(within(soundFold).queryByRole("button", { name: "ガイドを止める" })).toBeNull();
    expect(within(soundFold).getByRole("button", { name: "手順ガイドを始める（自動再生なし）" })).toBeDefined();
  });
});
