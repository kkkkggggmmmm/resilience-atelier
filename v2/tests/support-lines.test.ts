// The 支援先 directory (public consultation lines chosen on 2026-12-01): every number becomes a safe tel: link, every
// page is a plain https address, every entry says where it came from, and nothing in it makes a forbidden assertion.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { telHref } from "../src/adapters/externalLinkAdapter.ts";
import { compileDictionary, findForbiddenAssertions } from "../src/shared/forbiddenPhrases.ts";
import { parseForbiddenPhraseFile } from "../src/shared/parse.ts";
import { inspectBaseUrl } from "../src/shared/validators.ts";
import { SUPPORT_SECTIONS, SUPPORT_VERIFIED_ON } from "../src/shell/supportLines.ts";

const entries = SUPPORT_SECTIONS.flatMap((section) => section.entries);

describe("the 支援先 directory", () => {
  it("lists the sections that were chosen, the most urgent first", () => {
    expect(SUPPORT_SECTIONS.map((section) => section.heading)).toEqual([
      "救急車を呼ぶか迷うとき",
      "こころがつらいとき（24 時間）",
      "電話がつらいとき（チャット）",
      "住んでいる地域の相談",
      "暴力や被害にあっているとき",
      "職場のハラスメント",
    ]);
  });

  it("turns every phone number, alternatives included, into a safe tel: link", () => {
    const numbers = entries.flatMap((entry) => [entry.tel, ...(entry.altTels ?? []).map((alt) => alt.tel)]).filter((tel) => tel !== undefined);
    expect(numbers.length).toBeGreaterThanOrEqual(12);
    for (const number of numbers) {
      expect(telHref(number).ok, number).toBe(true);
    }
  });

  it("links only to plain https pages (no query, fragment or credentials)", () => {
    const urls = entries.flatMap((entry) => [entry.url, entry.source.url]).filter((url) => url !== undefined);
    for (const url of urls) {
      expect(inspectBaseUrl(url), url).toEqual([]);
    }
  });

  it("gives every entry a way to reach it, a note on hours, and its source", () => {
    for (const entry of entries) {
      expect(entry.tel !== undefined || entry.url !== undefined, entry.id).toBe(true);
      if (entry.url !== undefined) {
        expect(entry.linkLabel?.trim() ?? "", entry.id).not.toBe("");
      }
      expect(entry.hours.trim(), entry.id).not.toBe("");
      expect(entry.source.title.trim(), entry.id).not.toBe("");
    }
    expect(SUPPORT_VERIFIED_ON).toBe("2026-12-01");
  });

  it("keeps every id unique", () => {
    const ids = [...SUPPORT_SECTIONS.map((section) => section.id), ...entries.map((entry) => entry.id)];
    expect(ids).toHaveLength(new Set(ids).size);
  });

  it("makes no forbidden assertion (for example, that seeing a doctor is unnecessary)", () => {
    const raw: unknown = JSON.parse(readFileSync(new URL("../data/shared/forbidden-phrases.json", import.meta.url), "utf8"));
    const compiled = compileDictionary(parseForbiddenPhraseFile(raw).value);
    expect(compiled.ok).toBe(true);
    const texts = [
      ...SUPPORT_SECTIONS.map((section) => section.heading),
      ...entries.flatMap((entry) => [entry.name, entry.hours, entry.linkLabel ?? "", ...(entry.notes ?? []), ...(entry.altTels ?? []).map((alt) => alt.label)]),
    ];
    const hits = texts.filter((text) => compiled.ok && findForbiddenAssertions(text, compiled.value).length > 0);
    expect(hits).toEqual([]);
  });
});
