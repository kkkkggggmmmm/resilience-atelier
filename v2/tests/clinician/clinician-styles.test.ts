// The style rules the clinician screens depend on (src/styles/clinician.css), locked in so that a later edit cannot
// quietly break them: colours only from the shared tokens (so both themes and their contrast checks cover them),
// no text below 14px, nothing loaded from another site, and a touch target of at least 44px on every control.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../src/styles/clinician.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//gu, "");

/** The declarations of the rule whose selector list is exactly `selector` (at the start of a line). */
const ruleBody = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "u").exec(css)?.[1] ?? "";
};

describe("clinician.css", () => {
  it("takes every colour from the shared tokens and defines no colour of its own", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/iu);
    // A custom property is defined only where a declaration starts (after `{` or `;`); a BEM class such as
    // `.fact-tag--interactive:hover` also contains `--name:` and must not count.
    expect(css).not.toMatch(/(?:^|[{;])\s*--[a-z0-9-]+\s*:/u);
  });

  it("never sets text below 14px (sizes come from the type tokens, or are 14px or more)", () => {
    for (const [declaration, value = ""] of css.matchAll(/font-size:\s*([^;]+);/gu)) {
      if (value.startsWith("var(--text-")) {
        continue;
      }
      const match = /^([\d.]+)(rem|em|px)$/u.exec(value.trim());
      expect(match, declaration).not.toBeNull();
      const px = match?.[2] === "px" ? Number(match[1]) : Number(match?.[1]) * 16;
      expect(px, declaration).toBeGreaterThanOrEqual(14);
    }
  });

  it("loads no font, style or image from another site", () => {
    expect(css).not.toMatch(/@import|url\(\s*["']?https?:/u);
  });

  it.each([
    ".case-filter-btn",
    ".case-card__button",
    ".step-btn",
    ".check-option",
    '.lens-tablist [role="tab"]',
    ".compare-picker select",
    ".topic-btn",
    ".source-details summary",
    '.diagram-slider input[type="range"]',
  ])("gives %s a touch target of at least 44px", (selector) => {
    expect(ruleBody(selector), selector).toMatch(/min-height:\s*44px/u);
  });
});
