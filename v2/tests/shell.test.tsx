// @vitest-environment jsdom
// Task 8: the minimal shell — one-tap switch between the patient and clinician views, a calm sign on clinician
// screens with a way back, and 支援先 (support) one tap away from every screen, with 119 and 110 never split.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/#pocket");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const header = (): HTMLElement => screen.getByRole("banner");
const tap = (name: string): void => {
  fireEvent.click(within(header()).getByRole("button", { name }));
};
const mainHeading = (): HTMLElement => screen.getByRole("heading", { level: 1 });
const findMainHeading = (): Promise<HTMLElement> => screen.findByRole("heading", { level: 1 });

describe("the view switch", () => {
  it("opens in the patient view, with 支援先 and the switch in the header", () => {
    render(<App />);
    expect(within(header()).getByRole("button", { name: "支援先" })).toBeDefined();
    expect(within(header()).getByRole("button", { name: "当事者向け", pressed: true })).toBeDefined();
    expect(within(header()).getByRole("button", { name: "医療者・支援者向け", pressed: false })).toBeDefined();
    expect(mainHeading().textContent).toContain("当事者向け");
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("switches to the clinician view in one tap, with a calm sign and a way back", async () => {
    render(<App />);
    tap("医療者・支援者向け");
    expect((await findMainHeading()).textContent).toContain("医療者・支援者向け");
    expect(within(header()).getByRole("button", { name: "医療者・支援者向け", pressed: true })).toBeDefined();
    const sign = screen.getByRole("note");
    expect(sign.textContent).toContain("医療者・支援者向けの検討教材です。");
    fireEvent.click(within(sign).getByRole("button", { name: "当事者用の画面へ戻る" }));
    expect(mainHeading().textContent).toContain("当事者向け");
    expect(within(header()).getByRole("button", { name: "当事者向け", pressed: true })).toBeDefined();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("puts 支援先 first in the header, so a keyboard reaches it before anything else", () => {
    render(<App />);
    const buttons = within(header()).getAllByRole("button").map((button) => button.textContent);
    expect(buttons).toEqual(["支援先", "当事者向け", "医療者・支援者向け"]);
  });

  it("switches back from the header in one tap as well", async () => {
    render(<App />);
    tap("医療者・支援者向け");
    await findMainHeading();
    tap("当事者向け");
    expect(mainHeading().textContent).toContain("当事者向け");
  });
});

describe("支援先 (support)", () => {
  it.each([
    ["the patient view", [], "当事者向け"],
    ["the clinician view", ["医療者・支援者向け"], "医療者・支援者向け"],
  ])("opens in one tap from %s and returns to where the person was", async (_label, before, back) => {
    render(<App />);
    for (const name of before) {
      tap(name);
      await findMainHeading();
    }
    tap("支援先");
    expect(mainHeading().textContent).toBe("支援先");
    expect(document.activeElement).toBe(mainHeading());
    expect(within(header()).getByRole("button", { name: "支援先" }).getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "もとの画面へ戻る" }));
    expect((await findMainHeading()).textContent).toContain(back);
  });

  it("puts emergency calls and everyday consultation under separate headings", () => {
    render(<App />);
    tap("支援先");
    const urgent = screen.getByRole("region", { name: "いますぐ危ないとき" });
    expect(within(urgent).getByRole("link", { name: /119/u }).getAttribute("href")).toBe("tel:119");
    expect(within(urgent).getByRole("link", { name: /110/u }).getAttribute("href")).toBe("tel:110");
    const usual = screen.getByRole("region", { name: "いつもの相談" });
    expect(within(usual).queryAllByRole("link")).toEqual([]);
  });

  it("renders 119 and 110 as whole numbers with the class that keeps them on one line", () => {
    // The CSS rule itself (white-space: nowrap; flex: none) is checked in tests/shell-styles.test.ts.
    render(<App />);
    tap("支援先");
    const urgent = screen.getByRole("region", { name: "いますぐ危ないとき" });
    for (const number of ["119", "110"]) {
      const link = within(urgent).getByRole("link", { name: new RegExp(`^${number} `, "u") });
      expect(link.textContent).toBe(number);
      expect(link.classList.contains("support-number")).toBe(true);
    }
  });

  it("lists the public consultation lines that were chosen, each under its own heading", () => {
    render(<App />);
    tap("支援先");
    const expected: [string, string[]][] = [
      ["救急車を呼ぶか迷うとき", ["tel:%237119"]],
      ["こころがつらいとき", ["tel:0120279338", "tel:0120061338"]],
      ["電話がつらいとき（チャット）", []],
      ["住んでいる地域の相談", ["tel:0570064556", "tel:0120783556"]],
      ["暴力や被害にあっているとき", ["tel:0120279889", "tel:%238891", "tel:%239110"]],
      ["職場のハラスメント", []],
    ];
    for (const [heading, tels] of expected) {
      const region = screen.getByRole("region", { name: heading });
      const hrefs = within(region)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href") ?? "");
      for (const tel of tels) {
        expect(hrefs, heading).toContain(tel);
      }
    }
  });

  it("opens web consultations in a new tab, marked as external, without telling the other site where the person came from", () => {
    render(<App />);
    tap("支援先");
    for (const heading of ["電話がつらいとき（チャット）", "職場のハラスメント"]) {
      const links = within(screen.getByRole("region", { name: heading })).getAllByRole("link");
      expect(links.length, heading).toBeGreaterThan(0);
      for (const link of links) {
        expect(link.getAttribute("href")).toMatch(/^https:\/\//u);
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("rel")).toBe("noopener noreferrer");
        expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
        expect(link.textContent).toContain("外部サイト");
      }
    }
  });

  it("says where the numbers came from and when they were checked", () => {
    render(<App />);
    tap("支援先");
    const sources = screen.getByRole("region", { name: "出典と確認日" });
    expect(sources.textContent).toContain("2026 年 12 月 1 日");
    expect(within(sources).getAllByRole("link").length).toBeGreaterThanOrEqual(5);
  });

  it("lets a long number break only after a hyphen when the screen is very narrow", () => {
    render(<App />);
    tap("支援先");
    const link = screen.getByRole("link", { name: /^0120-061-338 /u });
    expect(link.textContent).toBe("0120-061-338");
    expect(link.querySelectorAll("wbr")).toHaveLength(2);
  });

  it("asks the browser to print, and suggests a paper copy when printing is not possible", () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    render(<App />);
    tap("支援先");
    fireEvent.click(screen.getByRole("button", { name: "この画面を印刷する" }));
    expect(print).toHaveBeenCalledTimes(1);
    vi.stubGlobal("print", undefined);
    fireEvent.click(screen.getByRole("button", { name: "この画面を印刷する" }));
    // 支援先には「自分の連絡先」の知らせ（role="status"）もあるので、印刷の知らせを文で探し、知らせの欄に出ていることを確かめる（B-13）
    const printNotice = screen.getByText(/この環境では印刷できません/u);
    expect(printNotice.getAttribute("role")).toBe("status");
    expect(printNotice.textContent).toContain("紙に書き写して");
  });

  it("explains manual dialing for # short-code lines such as #7119 and updates document.title on navigation", () => {
    render(<App />);
    expect(document.title).toContain("当事者向け");
    tap("医療者・支援者向け");
    expect(document.title).toContain("医療者・支援者向け");
    tap("支援先");
    expect(document.title).toContain("支援先");
    const region7119 = screen.getByRole("region", { name: "救急車を呼ぶか迷うとき" });
    expect(region7119.textContent).toContain("電話アプリで");
  });
});

describe("how 支援先 is laid out", () => {
  it("offers an index of the other places to ask, and every entry in it leads to its section", () => {
    render(<App />);
    tap("支援先");
    const index = screen.getByRole("navigation", { name: "ほかの相談先" });
    const links = within(index).getAllByRole("link");
    expect(links.length).toBe(7);
    for (const link of links) {
      const target = link.getAttribute("href") ?? "";
      expect(target).toMatch(/^#support-/u);
      const section = document.getElementById(target.slice(1));
      expect(section, target).not.toBeNull();
      expect(section?.querySelector("h2")).not.toBeNull();
    }
  });

  it("states urgency in words as well as colour: 緊急 for 119/110, 急ぎの相談 for #7119", () => {
    render(<App />);
    tap("支援先");
    expect(within(screen.getByRole("region", { name: "いますぐ危ないとき" })).getByText("緊急")).toBeDefined();
    expect(within(screen.getByRole("region", { name: "救急車を呼ぶか迷うとき" })).getByText("急ぎの相談")).toBeDefined();
  });

  it("gives every place to ask its own heading, so it can be reached by heading navigation", () => {
    render(<App />);
    tap("支援先");
    const names = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(names).toContain("#いのちSOS");
    expect(names).toContain("総合労働相談コーナー");
    expect(names.length).toBeGreaterThanOrEqual(11);
  });
});

describe("the ontology placeholder", () => {
  it("shows on the clinician home screen that the shared data loaded with no violation", async () => {
    render(<App />);
    tap("医療者・支援者向け");
    const status = await screen.findByRole("region", { name: "共通オントロジーの読み込み" });
    expect(status.textContent).toMatch(/モジュール\s*15\s*件/u);
    expect(status.textContent).toContain("違反 0 件");
  });

  it("keeps the developer check off the patient home screen unless the address asks for it with ?dev=1 (B-1)", async () => {
    render(<App />);
    expect(screen.queryByRole("region", { name: "共通オントロジーの読み込み" })).toBeNull();
    cleanup();
    window.history.replaceState(null, "", "/?dev=1#pocket");
    render(<App />);
    const status = await screen.findByRole("region", { name: "共通オントロジーの読み込み" });
    expect(status.textContent).toMatch(/モジュール\s*15\s*件/u);
    expect(status.textContent).toContain("違反 0 件");
    window.history.replaceState(null, "", "/#pocket");
  });

  it("lists the five shelves of the patient view in plain words", () => {
    render(<App />);
    const shelves = screen.getByRole("list", { name: "アトリエの 5 つの棚" });
    expect(within(shelves).getAllByRole("listitem")).toHaveLength(5);
  });

  it("shows how many entries each shelf holds, counted from the shared data", () => {
    render(<App />);
    const shelves = within(screen.getByRole("list", { name: "アトリエの 5 つの棚" })).getAllByRole("listitem");
    const text = shelves.map((item) => item.textContent.replace(/\s+/gu, " "));
    expect(text).toContain("対人・境界工夫 5 件");
    expect(text).toContain("治療相談・安全計画相談の準備 4 件");
  });

  it("does not show the development stage (V1 α) to the patient; the heading says only who the page is for (B-1)", () => {
    render(<App />);
    expect(mainHeading().textContent).toBe("当事者向け");
    expect(document.body.textContent).not.toContain("V1 α");
  });
});

describe("the day/night switch (C-1)", () => {
  // 見える文字は「切り替えた先」の名前。読み上げの名前もその文字から始め、押した状態は付けない
  it("is named from the words it shows, says what it does, and carries no pressed state", () => {
    render(<App />);
    try {
      const toNight = screen.getByRole("button", { name: /^藍の闇/u });
      expect(toNight.textContent).toContain("夜の表示に切り替える");
      expect(toNight.hasAttribute("aria-pressed")).toBe(false);
      expect(toNight.hasAttribute("aria-label")).toBe(false);
      fireEvent.click(toNight);
      const toDay = screen.getByRole("button", { name: /^藍の紙/u });
      expect(toDay.textContent).toContain("昼の表示に切り替える");
      expect(toDay.hasAttribute("aria-pressed")).toBe(false);
      expect(screen.queryByRole("button", { name: /^藍の闇/u })).toBeNull();
      fireEvent.click(toDay);
      expect(screen.getByRole("button", { name: /^藍の闇/u })).toBeDefined();
    } finally {
      window.localStorage.removeItem("atelier-v2-theme");
    }
  });
});
