// Task 8: the style rules the shell depends on. 119 and 110 must never break across two lines, however narrow the
// screen (the fix carried over from 0.4.0), and the layout must stay calm and usable at 320px.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/styles/base.css", import.meta.url), "utf8");

/** The declarations of the rule whose selector list is exactly `selector` (at the start of a line). */
const ruleBody = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "u").exec(css)?.[1] ?? "";
};

describe("base.css", () => {
  it("keeps the buttons of 支援先 from turning into ovals when enlarged text wraps them (pill on one line, rounded box on two)", () => {
    for (const selector of [".support-actions button", ".support-quick-back", ".my-contacts__button"]) {
      const body = ruleBody(selector);
      expect(body, selector).toMatch(/border-radius:\s*max\(22px,\s*1\.375em\)/u);
      expect(body, selector).not.toMatch(/radius-pill/u);
    }
  });

  it("prints 自分の連絡先 as names and numbers only: no form, no buttons, no on-screen tag (B-13)", () => {
    const print = /@media print\s*\{([\s\S]*?)\n\}/u.exec(css)?.[1] ?? "";
    for (const part of [".my-contacts__head .my-contacts__chip", ".my-contacts__form", ".my-contacts__item-actions", ".my-contacts__controls"]) {
      expect(print, part).toContain(part);
    }
    expect(print).toMatch(/\.my-contacts__blanks\s*\{[^}]*display:\s*grid/u);
    expect(ruleBody(".my-contacts__blanks")).toMatch(/display:\s*none/u);
  });

  it("never lets 119 or 110 shrink or wrap", () => {
    const number = ruleBody(".support-number");
    expect(number).toMatch(/white-space:\s*nowrap/u);
    expect(number).toMatch(/flex:\s*none|flex-shrink:\s*0/u);
  });

  it("lets the label wrap, and moves the whole number below it when space runs out (no sideways scrolling at 200% text)", () => {
    const line = ruleBody(".support-line");
    expect(line).toMatch(/display:\s*flex/u);
    expect(line).toMatch(/flex-wrap:\s*wrap/u);
    const label = ruleBody(".support-label");
    expect(label).toMatch(/min-width:\s*0/u);
    expect(label).toMatch(/flex:\s*1 1 /u);
  });

  it("wraps the header on narrow screens, the product name included, and keeps 支援先 on one line", () => {
    expect(ruleBody(".app-header")).toMatch(/flex-wrap:\s*wrap/u);
    expect(ruleBody(".brand")).not.toMatch(/white-space:\s*nowrap/u);
    expect(ruleBody(".support-button")).toMatch(/white-space:\s*nowrap/u);
  });

  it("pins the header only when the screen is tall enough, so enlarged text never hides the content behind it", () => {
    expect(ruleBody(".app-header")).not.toMatch(/position:\s*sticky/u);
    const tall = /@media \(min-height:\s*[\d.]+em\)\s*\{([\s\S]*?)\n\}/u.exec(css)?.[1] ?? "";
    expect(tall).toMatch(/\.app-header\s*\{[^}]*position:\s*sticky/u);
    expect(tall).toMatch(/scroll-padding-top/u);
  });

  it("wraps the view switch button by button, and never splits the 開発版 tag", () => {
    expect(ruleBody(".view-switch")).toMatch(/flex-wrap:\s*wrap/u);
    expect(ruleBody(".brand-tag")).toMatch(/white-space:\s*nowrap/u);
  });

  it("gives every button in the header and on 支援先 a touch target of at least 44px", () => {
    for (const selector of [".view-switch button", ".support-button", ".domain-sign button", ".support-actions button"]) {
      expect(ruleBody(selector), selector).toMatch(/min-height:\s*44px/u);
    }
    expect(ruleBody(".support-number")).toMatch(/min-height:\s*(4[4-9]|[5-9]\d)px/u);
  });

  it("stops motion when the person asks for less, and prints only the content with light print tokens", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/u);
    const print = /@media print\s*\{([\s\S]*?)\n\}/u.exec(css)?.[1] ?? "";
    expect(print).toContain(".app-header");
    expect(print).toContain(".support-actions");
    // 「いま受付中」の札と時間外の一言は時刻で変わるため、紙には残さない（受付時間の文だけを印刷する）。
    expect(print).toContain(".support-now");
    expect(print).toMatch(/--paper:\s*#ffffff/u);
    expect(print).toMatch(/--sheet:\s*#ffffff/u);
    expect(print).toMatch(/--ink:\s*#000000/u);
    expect(print).toMatch(/--ink-soft:/u);
  });
});
