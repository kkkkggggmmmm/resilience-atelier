// The style rules that keep the clinician fact tags (F01…) usable, locked in for CI (jsdom has no layout; the real
// sizes are measured in e2e/phase2-fact-tags.spec.ts): a 44px touch target like the other controls, a wrapper that
// leaves the row so the tag cannot shrink into the fact text, and an opened fact placed after the row of tags.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../src/styles/clinician.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");

/** The declarations of the rule whose selector list is exactly `selector` (at the start of a line). */
const ruleBody = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "u").exec(css)?.[1] ?? "";
};

const pixels = (body: string, property: string): number => Number(new RegExp(`(?:^|;|\\s)${property}:\\s*(\\d+)px`, "u").exec(body)?.[1] ?? 0);

describe("clinician fact tag styles", () => {
  it("give a pressable fact tag a touch target of at least 44 x 44 px", () => {
    const body = ruleBody(".fact-tag--interactive");
    expect(pixels(body, "min-height")).toBeGreaterThanOrEqual(44);
    expect(pixels(body, "min-width")).toBeGreaterThanOrEqual(44);
  });

  it("take the tag's wrapper out of the row, so the tag cannot shrink into the text beside it", () => {
    expect(ruleBody(".fact-tag-wrap")).toMatch(/display:\s*contents/u);
  });

  it("place an opened fact after its row of tags", () => {
    expect(ruleBody(".fact-popover")).toMatch(/order:\s*1\b/u);
  });
});
