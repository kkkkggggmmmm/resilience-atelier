// The visual system in src/styles/base.css: colour tokens for the light and the night theme, checked against
// WCAG 2.2 / the Digital Agency design system (text 4.5:1, component edges 3:1), and the type rules (body 16px,
// line-height at least 1.5, nothing below 14px), so that a later edit cannot quietly break them.
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../src/styles/base.css", import.meta.url), "utf8");
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");

const declarations = (block: string): Map<string, string> =>
  new Map([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/gu)].map((match) => [match[1] ?? "", (match[2] ?? "").trim()]));

const firstBlock = (pattern: RegExp): string => pattern.exec(css)?.[1] ?? "";

const light = declarations(firstBlock(/(?:^|\n):root\s*\{([^}]*)\}/u));
const darkBySystem = declarations(
  firstBlock(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([^}]*)\}/u),
);
const darkByChoice = declarations(firstBlock(/(?:^|\n):root\[data-theme="dark"\]\s*\{([^}]*)\}/u));

const luminance = (hex: string): number => {
  const value = /^#([0-9a-f]{6})$/iu.exec(hex)?.[1];
  if (value === undefined) {
    throw new Error(`not a #rrggbb colour: ${hex}`);
  }
  const channel = (offset: number): number => {
    const c = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
};
const contrast = (a: string, b: string): number => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
};

const TEXT_PAIRS: [string, string][] = [
  ["ink", "paper"],
  ["ink-soft", "paper"],
  ["ink", "sheet"],
  ["ink-soft", "sheet"],
  ["ai", "paper"],
  ["ai", "sheet"],
  ["ai-ink", "ai"],
  ["ink", "ai-wash"],
  ["ai", "ai-wash"],
  ["koke", "paper"],
  ["hi", "paper"],
  ["hi", "sheet"],
  ["hi-ink", "hi"],
  ["hi", "hi-wash"],
  ["kohaku", "paper"],
  ["kohaku", "kohaku-wash"],
];
const EDGE_PAIRS: [string, string][] = [
  ["rule-strong", "paper"],
  ["rule-strong", "sheet"],
  ["focus-ring", "paper"],
  ["hi", "paper"],
  ["ai", "paper"],
  ["kohaku", "paper"],
];

describe.each([
  ["the light theme", light],
  ["the night theme", darkBySystem],
])("colour tokens in %s", (_label, tokens) => {
  const token = (name: string): string => {
    const value = tokens.get(name) ?? light.get(name);
    if (value === undefined) {
      throw new Error(`missing token --${name}`);
    }
    return value;
  };

  it.each(TEXT_PAIRS)("keeps text in --%s on --%s at 4.5:1 or more", (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(EDGE_PAIRS)("keeps edges in --%s against --%s at 3:1 or more", (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(3);
  });
});

describe("the theme structure", () => {
  it("defines every colour on the bare :root first, and redefines it the same way for both dark switches", () => {
    expect(darkBySystem.size).toBeGreaterThan(10);
    for (const name of darkBySystem.keys()) {
      expect(light.has(name), `--${name} is first defined on :root`).toBe(true);
    }
    expect(Object.fromEntries(darkByChoice)).toEqual(Object.fromEntries(darkBySystem));
  });

  it("keeps the page ground a near-neutral white, not the cream of template palettes", () => {
    const paper = light.get("paper") ?? "";
    const [r, g, b] = [1, 3, 5].map((offset) => Number.parseInt(paper.slice(offset, offset + 2), 16));
    expect(Math.max(r ?? 0, g ?? 0, b ?? 0) - Math.min(r ?? 0, g ?? 0, b ?? 0)).toBeLessThanOrEqual(4);
    expect(luminance(paper)).toBeGreaterThan(0.95);
  });

  it("keeps index.html, manifest.webmanifest and icon.svg aligned with the current palette (no legacy pine-green or cream)", () => {
    const manifest = readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8");
    const iconSvg = readFileSync(new URL("../public/icons/icon.svg", import.meta.url), "utf8");
    for (const text of [indexHtml, manifest, iconSvg]) {
      expect(text.toLowerCase()).not.toContain("#1d5244");
      expect(text.toLowerCase()).not.toContain("#f6f3eb");
    }
    expect(indexHtml).toMatch(/name="theme-color"[^>]*prefers-color-scheme:\s*light/u);
    expect(indexHtml).toMatch(/name="theme-color"[^>]*prefers-color-scheme:\s*dark/u);
  });
});

describe("type and lettering", () => {
  it("sets body text at 16px with line-height 1.5 or more and 0.02em tracking (Digital Agency text style)", () => {
    expect(light.get("text-body")).toBe("1rem");
    expect(Number(light.get("leading-body"))).toBeGreaterThanOrEqual(1.5);
    expect(light.get("tracking-body")).toBe("0.02em");
  });

  it("never sets text below 14px", () => {
    const sizes = [...css.matchAll(/(?:font-size|--text-[a-z0-9-]+):\s*([\d.]+)(rem|px|em)\b/gu)];
    expect(sizes.length).toBeGreaterThan(5);
    for (const [declaration, value = "0", unit] of sizes) {
      const px = unit === "px" ? Number(value) : Number(value) * 16;
      expect(px, declaration).toBeGreaterThanOrEqual(14);
    }
  });

  it("bundles the hand lettering (Klee One) for the wordmark only, from the app itself, with its licence", () => {
    const face = /@font-face\s*\{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(face).toMatch(/url\("\.\.\/assets\/fonts\/klee-one-wordmark\.woff2"\)/u);
    expect(face).toMatch(/unicode-range:\s*U\+30A2, U\+30A8, U\+30B8, U\+30B9, U\+30C8, U\+30EA, U\+30EC, U\+30F3, U\+30FB;/u);
    const font = new URL("../src/assets/fonts/klee-one-wordmark.woff2", import.meta.url);
    expect(existsSync(font)).toBe(true);
    expect(statSync(font).size).toBeLessThan(10_000);
    expect(existsSync(new URL("../src/assets/fonts/OFL-Klee-One.txt", import.meta.url))).toBe(true);
  });

  it("loads no font or style from another site (nothing about the person is sent out)", () => {
    for (const text of [css, indexHtml]) {
      expect(text).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com|@import\s+url\(\s*["']?https?:/u);
    }
  });

  it("sets headings to break between phrases and balance their lines where the browser can", () => {
    const headings = /(?:^|\n)h1,\s*h2,\s*h3\s*\{([^}]*)\}/u.exec(css)?.[1] ?? "";
    expect(headings).toMatch(/word-break:\s*auto-phrase/u);
    expect(headings).toMatch(/text-wrap:\s*balance/u);
    expect(headings).toMatch(/font-feature-settings:\s*"palt"/u);
  });
});
