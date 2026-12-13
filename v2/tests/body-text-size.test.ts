// C-2：説明の文は本文の大きさ（16px = var(--text-body)）で出す。14px（var(--text-note)）は、札・ボタンの中の短い言葉・
// 表の見出しのような短い言葉だけに使う。直す前は、ポケット 12 文のうち 7 文、スタジオ 22 文のうち 19 文が 14px だった。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (name: string): string => readFileSync(new URL(`../src/styles/${name}`, import.meta.url), "utf8");
const sheets = { "base.css": read("base.css"), "patient.css": read("patient.css"), "clinician.css": read("clinician.css") };

/** 選択子の並びがちょうど `selector` の規則の中身（行頭から） */
const ruleBody = (css: string, selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").replace(/,\s*/gu, ",\\s*");
  return new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "u").exec(css)?.[1] ?? "";
};

const SENTENCES: readonly (readonly [keyof typeof sheets, string])[] = [
  ["patient.css", ".patient-review-note, .patient-note"],
  ["patient.css", ".patient-field label"],
  ["patient.css", ".patient-checkbox"],
  ["patient.css", ".clinic-preview__note"],
  ["patient.css", ".module-card__when"],
  ["patient.css", ".still-frame__visual"],
  ["patient.css", ".sound-alternatives p"],
  ["patient.css", ".patient-status"],
  ["patient.css", ".patient-error"],
  ["patient.css", ".offline-banner"],
  ["patient.css", ".patient-review-disclosure"],
  ["patient.css", ".pocket-support-line"],
  ["patient.css", ".save-notice"],
  ["patient.css", ".shelf-timeline__item"],
  ["patient.css", ".sync-safety-guide dd"],
  ["patient.css", ".prototype-note__detail"],
  ["patient.css", ".module-fold__hint"],
  ["base.css", ".update-banner"],
  ["base.css", ".route-notice"],
  ["base.css", ".support-shortcode-note"],
  ["base.css", ".my-contacts__privacy"],
  ["base.css", ".support-sources"],
  ["base.css", ".support-availability"],
  ["clinician.css", ".case-card__focus"],
  ["clinician.css", ".catalog-note"],
];

describe("C-2 sentences are set at the body size", () => {
  it.each(SENTENCES)("%s %s uses var(--text-body)", (sheet, selector) => {
    const body = ruleBody(sheets[sheet], selector);
    expect(body, `${sheet} ${selector}`).not.toBe("");
    expect(body).toMatch(/font-size:\s*var\(--text-body\)/u);
  });

  it("keeps the body size at 16px and the small size for short labels only", () => {
    expect(sheets["base.css"]).toMatch(/--text-body:\s*1rem;/u);
    expect(sheets["base.css"]).toMatch(/--text-note:\s*0\.875rem;/u);
    // 短い札は小さいまま（大きくすると、1 行に収まらず、かえって読みにくい）
    expect(ruleBody(sheets["patient.css"], ".gear-btn__duration")).toMatch(/font-size:\s*var\(--text-note\)/u);
    expect(ruleBody(sheets["clinician.css"], ".case-card__layers")).toMatch(/font-size:\s*var\(--text-note\)/u);
  });
});
