// @vitest-environment jsdom
// 段 2・B-5／B-6／B-7：全画面の表示、背の低い画面の支援先、支援先から戻る場所。
// - B-5：全画面のあいだは、キーボードの位置（フォーカス）が中だけを回る。閉じたら開いたボタンへ戻る。中にも「支援先」がある。
// - B-6：ヘッダーの「支援先」が画面から見えなくなったら、右下に小さな「支援先」が出る。
// - B-7：支援先から戻ると、同じ教材・症例・段階へ戻り、書きかけの文字も残る。押したボタンへフォーカスが戻る。
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/App.tsx";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/#pocket");
  vi.unstubAllGlobals();
});

function openAt(hash: string): void {
  window.history.replaceState(null, "", `/${hash}`);
  render(<App />);
}

function header(): HTMLElement {
  // 教材のページには、教材の見出しの <header> もあるので、アプリのヘッダーを名前で選ぶ
  const appHeader = document.querySelector<HTMLElement>(".app-header");
  if (appHeader === null) {
    throw new Error("アプリのヘッダーが見つかりません");
  }
  return appHeader;
}

function headerSupport(): HTMLElement {
  return within(header()).getByRole("button", { name: "支援先" });
}

function focusedText(): string {
  return document.activeElement?.textContent.trim() ?? "";
}

/** ポケットに 1 文を残し、その 1 文の「大きく読む」を返す */
function keepOneLineAndFindReadLarge(): HTMLElement {
  const starters = screen.getByRole("list", { name: "見本（そのまま使えます）" });
  const firstKeep = within(starters).getAllByRole("button", { name: "ポケットへ残す" })[0];
  if (firstKeep === undefined) {
    throw new Error("見本の「ポケットへ残す」が見つかりません");
  }
  fireEvent.click(firstKeep);
  return screen.getByRole("button", { name: "大きく読む" });
}

describe("B-5 full-screen views keep the keyboard inside and lead to 支援先", () => {
  it("moves focus into the read-large view, wraps Tab at both ends, and pulls stray focus back in", () => {
    openAt("#pocket");
    const readLarge = keepOneLineAndFindReadLarge();
    readLarge.focus();
    fireEvent.click(readLarge);
    const dialog = screen.getByRole("dialog", { name: "手元の一文（拡大表示）" });
    expect(dialog.contains(document.activeElement)).toBe(true);

    const buttons = within(dialog).getAllByRole("button");
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (first === undefined || last === undefined) {
      throw new Error("全画面の中にボタンがありません");
    }
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);

    // 後ろのページへフォーカスが移ろうとしても、中へ戻す
    headerSupport().focus();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("closes with Esc and returns focus to the button that opened it", () => {
    openAt("#pocket");
    const readLarge = keepOneLineAndFindReadLarge();
    readLarge.focus();
    fireEvent.click(readLarge);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "手元の一文（拡大表示）" })).toBeNull();
    expect(document.activeElement).toBe(readLarge);
  });

  it("offers 支援先 inside the read-large view, and coming back lands on the same 大きく読む button", () => {
    openAt("#pocket");
    const readLarge = keepOneLineAndFindReadLarge();
    readLarge.focus();
    fireEvent.click(readLarge);
    const dialog = screen.getByRole("dialog", { name: "手元の一文（拡大表示）" });
    fireEvent.click(within(dialog).getByRole("button", { name: "支援先" }));
    expect(screen.getByRole("heading", { level: 1, name: "支援先" })).toBeDefined();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getAllByRole("button", { name: /もとの画面へ戻る|前の画面へ戻る/u })[0] as HTMLElement);
    expect(window.location.hash).toBe("#pocket");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "大きく読む" }));
  });

  it("does the same for the clinic view: focus starts on 見せ終わる, 支援先 is inside, and closing returns to the show button", () => {
    openAt("#pocket");
    fireEvent.change(screen.getByLabelText(/診察で見せる一文/u), { target: { value: "薬の眠気がつらく、相談したいです。" } });
    fireEvent.click(screen.getByRole("button", { name: /この一文を控える/u }));
    fireEvent.click(screen.getByRole("button", { name: /診察で大きく見せる/u }));
    const dialog = screen.getByRole("dialog", { name: /診察で見せる一行（表示中）/u });
    expect(focusedText()).toBe("見せ終わる");
    expect(within(dialog).getByRole("button", { name: "支援先" })).toBeDefined();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(focusedText()).toContain("診察で大きく見せる");
  });
});

describe("B-6 a small 支援先 appears when the header one has scrolled out of view", () => {
  it("shows the corner button only while the header button is out of view, and it opens 支援先 in one tap", () => {
    let report: ((ratio: number) => void) | undefined;
    class FakeObserver {
      private readonly callback: IntersectionObserverCallback;
      constructor(callback: IntersectionObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element): void {
        report = (ratio) => {
          this.callback([{ target, intersectionRatio: ratio, isIntersecting: ratio > 0 } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
        };
      }
      disconnect(): void {
        report = undefined;
      }
    }
    vi.stubGlobal("IntersectionObserver", FakeObserver);
    openAt("#studio/mod-pause-reply");
    expect(screen.getAllByRole("button", { name: "支援先" })).toHaveLength(1);

    act(() => {
      report?.(0);
    });
    const buttons = screen.getAllByRole("button", { name: "支援先" });
    expect(buttons).toHaveLength(2);
    const corner = buttons.find((button) => button.classList.contains("support-button--floating"));
    expect(corner).toBeDefined();

    act(() => {
      report?.(1);
    });
    expect(screen.getAllByRole("button", { name: "支援先" })).toHaveLength(1);

    act(() => {
      report?.(0.2);
    });
    fireEvent.click(document.querySelector(".support-button--floating") as HTMLElement);
    expect(screen.getByRole("heading", { level: 1, name: "支援先" })).toBeDefined();
    // 支援先の画面では、右下の「支援先」は出さない
    expect(document.querySelector(".support-button--floating")).toBeNull();
  });
});

describe("B-7 coming back from 支援先 returns to the same place", () => {
  it("keeps the module, the half-written line and the button that was pressed", () => {
    openAt("#studio/mod-pause-reply");
    const field = screen.getByLabelText<HTMLTextAreaElement>(/言い換えたい一文/u);
    fireEvent.change(field, { target: { value: "書きかけの一文" } });
    const support = headerSupport();
    support.focus();
    fireEvent.click(support);
    expect(screen.getByRole("heading", { level: 1, name: "支援先" })).toBeDefined();
    expect(window.location.hash).toBe("#support");
    // 後ろの画面は、消さずに隠しているだけ
    expect(document.querySelector(".app-home")?.hasAttribute("hidden")).toBe(true);

    fireEvent.click(screen.getAllByRole("button", { name: /もとの画面へ戻る|前の画面へ戻る/u })[0] as HTMLElement);
    expect(window.location.hash).toBe("#studio/mod-pause-reply");
    expect(screen.getByRole("heading", { level: 2, name: "返事は、確かめてからでいい" })).toBeDefined();
    expect((screen.getByLabelText<HTMLTextAreaElement>(/言い換えたい一文/u)).value).toBe("書きかけの一文");
    expect(document.activeElement).toBe(headerSupport());
  });

  it("also keeps everything when the person uses the browser's back", () => {
    openAt("#studio/mod-pause-reply");
    fireEvent.change(screen.getByLabelText(/言い換えたい一文/u), { target: { value: "書きかけの一文" } });
    fireEvent.click(headerSupport());
    expect(screen.getByRole("heading", { level: 1, name: "支援先" })).toBeDefined();

    act(() => {
      window.history.replaceState(null, "", "/#studio/mod-pause-reply");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByRole("heading", { level: 1, name: "支援先" })).toBeNull();
    expect((screen.getByLabelText<HTMLTextAreaElement>(/言い換えたい一文/u)).value).toBe("書きかけの一文");
  });

  it("returns the clinician view to the same case and step", async () => {
    openAt("#clinician/C-01/lenses");
    expect(await screen.findByRole("heading", { name: "3. マルチレンズ見立て" })).toBeDefined();
    fireEvent.click(headerSupport());
    expect(screen.getByRole("heading", { level: 1, name: "支援先" })).toBeDefined();
    fireEvent.click(screen.getAllByRole("button", { name: /もとの画面へ戻る|前の画面へ戻る/u })[0] as HTMLElement);
    expect(window.location.hash).toBe("#clinician/C-01/lenses");
    expect(screen.getByRole("heading", { name: "3. マルチレンズ見立て" })).toBeDefined();
  });
});
