// @vitest-environment jsdom
// C-3：知らないアドレスを開いても、黙って別の画面を出さない。「見つかりませんでした」と一言出し、
// 代わりに出している画面を言い、アドレスもその画面のものに書き換える。教材から一覧へ戻ると、読んでいた教材のカードへ戻る。
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { PATIENT_MODULES } from "../src/patient/patientData.ts";
import { resolveRouteHash } from "../src/shell/navigation.ts";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/#pocket");
});

const KNOWN = new Set(PATIENT_MODULES.map((mod) => mod.id));
const isKnown = (id: string): boolean => KNOWN.has(id);
const firstModuleId = PATIENT_MODULES[0]?.id ?? "";

function openAt(hash: string): void {
  window.history.replaceState(null, "", `/${hash}`);
  render(<App />);
}

const notice = (): HTMLElement | null => document.querySelector<HTMLElement>(".route-notice");

describe("resolveRouteHash (C-3)", () => {
  it("says what was not found, and picks the nearest screen to show instead", () => {
    expect(resolveRouteHash("#nope", "patient", isKnown)).toEqual({
      route: { view: "patient", page: "home", space: "pocket" },
      notFound: "page",
    });
    expect(resolveRouteHash("#studio/no-such-module", "patient", isKnown)).toEqual({
      route: { view: "patient", page: "home", space: "studio" },
      notFound: "module",
    });
    expect(resolveRouteHash("#studio/%", "patient", isKnown)?.notFound).toBe("module");
    expect(resolveRouteHash("#clinician/C-99", "patient", isKnown)).toEqual({
      route: { view: "clinician", page: "home", space: "pocket" },
      notFound: "case",
    });
    expect(resolveRouteHash("#clinician/C-01/no-step", "patient", isKnown)).toEqual({
      route: { view: "clinician", page: "home", space: "pocket", caseId: "C-01" },
      notFound: "step",
    });
  });

  it("finds every real address, and leaves in-page marks such as #main alone", () => {
    for (const hash of ["", "#", "#pocket", "#studio", "#studio/", "#shelf", "#support", "#clinician", "#clinician/C-10", "#clinician/C-01/brief", "#clinician/C-01/lenses"]) {
      expect(resolveRouteHash(hash, "patient", isKnown)?.notFound, hash).toBeUndefined();
    }
    expect(resolveRouteHash(`#studio/${firstModuleId}`, "patient", isKnown)).toEqual({
      route: { view: "patient", page: "home", space: "studio", moduleId: firstModuleId },
    });
    expect(resolveRouteHash("#main", "patient", isKnown)).toBeUndefined();
    expect(resolveRouteHash("#support-usual", "patient", isKnown)).toBeUndefined();
  });
});

describe("the app says when an address was not found (C-3)", () => {
  it.each([
    ["#nope", "そのページは見つかりませんでした。はじめの画面（今すぐポケット）を表示しています。", "#pocket"],
    ["#studio/no-such-module", "その教材は見つかりませんでした。今日のスタジオの一覧を表示しています。", "#studio"],
    ["#clinician/C-99", "その症例は見つかりませんでした。症例の一覧を表示しています。", "#clinician"],
    ["#clinician/C-01/no-step", "その段は見つかりませんでした。C-01 の最初の段を表示しています。", "#clinician/C-01"],
  ])("opening %s shows a notice and rewrites the address", (hash, text, shownHash) => {
    openAt(hash);
    expect(notice()?.textContent).toBe(text);
    expect(notice()?.getAttribute("role")).toBe("status");
    expect(window.location.hash).toBe(shownHash);
  });

  it("stays on the current screen when the address changes to an unknown one, then clears the notice on the next move", () => {
    openAt("#shelf");
    expect(notice()).toBeNull();
    // ブラウザと同じく、# が変わると popstate と hashchange が続けて届く（1 つ目でアドレスを書き換えたあとに 2 つ目が来る）
    act(() => {
      window.history.replaceState(null, "", "/#nope-while-open");
      window.dispatchEvent(new PopStateEvent("popstate"));
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(notice()?.textContent).toBe("そのページは見つかりませんでした。いまの画面のままです。");
    expect(window.location.hash).toBe("#shelf");
    expect(screen.getByRole("button", { name: /3\. アトリエの棚/u }).getAttribute("aria-current")).toBe("page");

    fireEvent.click(screen.getByRole("button", { name: /1\. 今すぐポケット/u }));
    expect(notice()).toBeNull();
  });

  it("says nothing for a real address, or when 本文へ移動 jumps to #main", () => {
    openAt("#studio");
    expect(notice()).toBeNull();
    act(() => {
      window.history.replaceState(null, "", "/#main");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(notice()).toBeNull();
  });
});

describe("going back from a module returns to its card (C-3)", () => {
  it("puts focus on the card of the module that was open, not on the top of the list", () => {
    openAt("#studio");
    const cards = screen.getAllByRole("button").filter((button) => button.classList.contains("module-card__btn"));
    const sixth = cards[5];
    if (sixth === undefined) {
      throw new Error("教材のカードが 6 枚未満です");
    }
    const title = sixth.querySelector(".module-card__title")?.textContent ?? "";
    fireEvent.click(sixth);
    fireEvent.click(screen.getAllByRole("button", { name: /一覧へ戻る/u })[0] as HTMLElement);
    const focused = document.activeElement;
    expect(focused?.classList.contains("module-card__btn")).toBe(true);
    expect(focused?.querySelector(".module-card__title")?.textContent).toBe(title);
  });

  it("returns to the top after 「今は見送る」, so the notice there can be read", () => {
    openAt("#studio");
    const scroller = document.scrollingElement ?? document.documentElement;
    const firstCard = screen.getAllByRole("button").find((button) => button.classList.contains("module-card__btn"));
    if (firstCard === undefined) {
      throw new Error("教材のカードがありません");
    }
    fireEvent.click(firstCard);
    scroller.scrollTop = 500;
    fireEvent.click(screen.getByRole("button", { name: "今は見送る（このまま閉じる）" }));
    expect(scroller.scrollTop).toBe(0);
    expect(screen.getByText(/今日は見送ることにしました/u)).toBeDefined();
    expect(document.activeElement?.classList.contains("module-card__btn")).toBe(false);
  });
});
