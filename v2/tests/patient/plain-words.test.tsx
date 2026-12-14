// @vitest-environment jsdom
// 段 2・B-1／B-2：当事者の画面に、開発者向けの言葉を出さない。まだ本物でない機能は、枠の最初の 1 行で「試作」と分かる。
// 当事者の全ページ（ポケット・スタジオ・全教材・棚・支援先）を実際のアプリで開き、閉じた欄の中の文字や
// 読み上げ用の名前（aria-label など）まで含めて調べる。
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/App.tsx";
import { PATIENT_MODULES } from "../../src/patient/patientData.ts";
import { PROTOTYPE_LINE } from "../../src/patient/PrototypeNote.tsx";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/#pocket");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 当事者に見せない、開発者向けの言葉（レビュー B-1 で見つけたもの＋同じ種類のもの）。 */
const DEVELOPER_WORDS = [
  "V1 α",
  "NOT_RUN",
  "TIER_1",
  "TIER_2",
  "TIER_3",
  "オントロジー",
  "ローカルファースト",
  "E2E",
  "Passkey",
  "PBKDF2",
  "AES-GCM",
  "AAD",
  "JSON",
  "鍵束",
  "監修草案",
  "同期字幕",
  "省通信",
  "開発用の確認",
  "平文",
  "Web Crypto",
  "IndexedDB",
  "LLM",
  "fallback",
] as const;

function visibleAndHiddenWords(): string {
  const attributes = [...document.body.querySelectorAll("[aria-label], [title], [placeholder], [alt]")].flatMap((element) =>
    ["aria-label", "title", "placeholder", "alt"].map((name) => element.getAttribute(name) ?? ""),
  );
  return [document.body.textContent, document.title, ...attributes].join("\n");
}

function openAt(hash: string): void {
  window.history.replaceState(null, "", `/${hash}`);
  render(<App />);
}

const PATIENT_PAGES: readonly (readonly [string, string])[] = [
  ["ポケット", "#pocket"],
  ["スタジオ", "#studio"],
  ["棚", "#shelf"],
  ["支援先", "#support"],
  ...PATIENT_MODULES.map((module) => [`教材「${module.patientCopy.headline}」`, `#studio/${module.id}`] as const),
];

describe("B-1: 当事者の画面に、開発者向けの言葉を出さない", () => {
  it.each(PATIENT_PAGES)("%s に、開発者向けの言葉が 0", async (_name, hash) => {
    openAt(hash);
    await screen.findByRole("heading", { level: 1 });
    const text = visibleAndHiddenWords();
    expect(DEVELOPER_WORDS.filter((word) => text.includes(word))).toEqual([]);
  });

  it("「開発用の確認」は、当事者の画面では出さず、アドレスに ?dev=1 を付けたときだけ出す", async () => {
    openAt("#pocket");
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("region", { name: "共通オントロジーの読み込み" })).toBeNull();
    cleanup();

    window.history.replaceState(null, "", "/?dev=1#pocket");
    render(<App />);
    const status = await screen.findByRole("region", { name: "共通オントロジーの読み込み" });
    expect(status.textContent).toContain("開発用の確認");
    expect(status.textContent).toContain("違反 0 件");
  });
});

describe("B-2: まだ本物でない機能は、枠の最初の 1 行で「試作」と分かる", () => {
  const firstNoteIn = (region: HTMLElement): HTMLElement | null => region.querySelector(".prototype-note");

  it("暗号化した同期は、見出しの次の 1 行が「試作です。まだ使えません。」で、引き継ぎには使えないと書く", async () => {
    openAt("#shelf");
    const sync = await screen.findByRole("region", { name: /暗号化した同期（試作）/u });
    const note = firstNoteIn(sync);
    expect(note?.textContent).toContain(PROTOTYPE_LINE);
    expect(note?.textContent).toContain("機種変更や別の端末への引き継ぎには使えません");
    // 枠の中で、見出しの次に来る（ほかの説明やボタンより前）
    const order = [...sync.querySelectorAll("h3, .prototype-note, p, button")];
    expect(order[0]?.tagName).toBe("H3");
    expect(order[1]).toBe(note);
  });

  it("Web 版のお知らせは、試作と書き、使えない入力欄を出さない", async () => {
    openAt("#shelf");
    const notice = await screen.findByRole("region", { name: /穏やかなお知らせ（試作）/u });
    expect(firstNoteIn(notice)?.textContent).toContain(PROTOTYPE_LINE);
    expect(within(notice).queryByRole("textbox")).toBeNull();
  });

  it("AI につないでいない言い換えは、試作と書き、決まった例を出すことを先に伝える", async () => {
    const rephraseModule = PATIENT_MODULES.find((module) => module.id === "mod-pause-reply");
    expect(rephraseModule).toBeDefined();
    openAt("#studio/mod-pause-reply");
    const card = await screen.findByRole("region", { name: "自分の口調へ言い換える" });
    expect(card.firstElementChild?.classList.contains("prototype-note")).toBe(true);
    expect(card.firstElementChild?.textContent).toContain(PROTOTYPE_LINE);
    expect(card.firstElementChild?.textContent).toContain("あらかじめ用意した言い換えの例");
  });

  it("開く先のない独立アプリは、試作と書き、「開きます」とだけは言わない", async () => {
    const withApps = PATIENT_MODULES.find((module) => module.sisterApps.some((app) => app.targetAudience !== "clinician"));
    expect(withApps).toBeDefined();
    if (withApps === undefined) {
      return;
    }
    openAt(`#studio/${withApps.id}`);
    const heading = await screen.findByRole("heading", { name: "関連する独立アプリ" });
    const section = heading.closest("section");
    expect(section).not.toBeNull();
    if (section === null) {
      return;
    }
    expect(firstNoteIn(section)?.textContent).toContain(PROTOTYPE_LINE);
    expect(within(section).getAllByText("まだ開けません").length).toBeGreaterThan(0);
    for (const note of within(section).getAllByText(/別の独立アプリを開きます/u)) {
      expect(note.textContent).toMatch(/^使えるようになったら：/u);
    }
  });
});
