// The 支援先 directory (public consultation lines chosen on 2026-12-01): every number becomes a safe tel: link, every
// page is a plain https address, every entry says where it came from, and nothing in it makes a forbidden assertion.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { telHref } from "../src/adapters/externalLinkAdapter.ts";
import { compileDictionary, findForbiddenAssertions } from "../src/shared/forbiddenPhrases.ts";
import { parseForbiddenPhraseFile } from "../src/shared/parse.ts";
import { inspectBaseUrl } from "../src/shared/validators.ts";
import { ALWAYS_OPEN_FALLBACK_ID, alwaysOpenFallback, describeAvailability, SUPPORT_SECTIONS, type SupportEntry } from "../src/shell/supportLines.ts";

const entries = SUPPORT_SECTIONS.flatMap((section) => section.entries);

describe("the 支援先 directory", () => {
  it("lists the sections that were chosen, the most urgent first", () => {
    expect(SUPPORT_SECTIONS.map((section) => section.heading)).toEqual([
      "救急車を呼ぶか迷うとき",
      "こころがつらいとき",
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
      expect(entry.source.checkedOn, entry.id).toMatch(/^2026-12-(?:01|13)$/u);
    }
  });

  it("follows the operator's shorter hours for #いのちSOS (checked 2026-12-13) and puts the 24-hour line first", () => {
    const mind = SUPPORT_SECTIONS.find((section) => section.id === "mind");
    expect(mind?.entries.map((entry) => entry.id)).toEqual(["yorisoi", "inochi-sos"]);
    const sos = entries.find((entry) => entry.id === "inochi-sos");
    expect(sos?.hours).toContain("9 時〜22 時 30 分");
    expect(sos?.source.url).toBe("https://www.lifelink.or.jp/inochisos/");
    expect(sos?.source.checkedOn).toBe("2026-12-13");
    // No heading or short label promises 24 hours for a section that holds a line with shorter hours.
    for (const section of SUPPORT_SECTIONS) {
      const promises24h = /24 時間/u.test(section.heading) || /24 時間/u.test(section.shortLabel);
      const allAlways = section.entries.every((entry) => entry.schedule?.kind === "always");
      expect(promises24h && !allAlways, section.id).toBe(false);
    }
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

describe("the open-now label (from the device clock only)", () => {
  const byId = (id: string): SupportEntry => {
    const entry = entries.find((candidate) => candidate.id === id);
    if (entry === undefined) {
      throw new Error(`missing ${id}`);
    }
    return entry;
  };
  // Local wall-clock times (the label reads getHours/getDate, so these hold in any time zone).
  const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 11, day, hour, minute);

  it("never says a line with shorter hours is open at 23:00", () => {
    for (const entry of entries) {
      const availability = describeAvailability(entry, at(14, 23));
      if (availability === undefined || entry.schedule?.kind === "always") {
        continue;
      }
      expect(availability.state, entry.id).not.toBe("open");
    }
    expect(describeAvailability(byId("inochi-sos"), at(14, 23))).toEqual({ state: "closed", label: "受付時間外（9:00〜22:30）" });
  });

  it("opens #いのちSOS from 9:00 up to, but not including, 22:30", () => {
    const sos = byId("inochi-sos");
    expect(describeAvailability(sos, at(14, 8, 59))?.state).toBe("closed");
    expect(describeAvailability(sos, at(14, 9, 0))).toEqual({ state: "open", label: "いま受付中（9:00〜22:30）" });
    expect(describeAvailability(sos, at(14, 22, 29))?.state).toBe("open");
    expect(describeAvailability(sos, at(14, 22, 30))?.state).toBe("closed");
  });

  it("judges いのちの電話's free line and its paid navi-dial separately, and knows the 10th's long window", () => {
    const line = byId("inochi-no-denwa");
    expect(describeAvailability(line, at(14, 11))).toEqual({
      state: "partly",
      label: "フリーダイヤルは時間外（16〜21 時）・ナビダイヤル（通話料あり）はいま受付中（10〜22 時）",
    });
    expect(describeAvailability(line, at(14, 16, 30))).toEqual({ state: "open", label: "いま受付中（16〜21 時）" });
    expect(describeAvailability(line, at(14, 22, 0))).toEqual({ state: "closed", label: "受付時間外（16〜21 時）" });
    expect(describeAvailability(line, at(10, 7, 59))?.state).toBe("closed");
    expect(describeAvailability(line, at(10, 8, 0))).toEqual({ state: "open", label: "いま受付中（10 日の特別受付・翌朝 8 時まで）" });
    expect(describeAvailability(line, at(11, 7, 59))).toEqual({ state: "open", label: "いま受付中（10 日の特別受付・翌朝 8 時まで）" });
    expect(describeAvailability(line, at(11, 8, 0))?.state).toBe("closed");
  });

  it("keeps the 24-hour lines open and tells DV相談＋'s phone and chat apart", () => {
    for (const id of ["yorisoi", "anata-no-ibasho"]) {
      expect(describeAvailability(byId(id), at(14, 3))).toEqual({ state: "open", label: "いま受付中（24 時間）" });
    }
    expect(describeAvailability(byId("dv-plus"), at(14, 13))).toEqual({ state: "open", label: "電話・チャットともいま受付中" });
    expect(describeAvailability(byId("dv-plus"), at(14, 23))).toEqual({ state: "open", label: "電話はいま受付中（24 時間）・チャットは 12〜22 時" });
  });

  it("offers a 24-hour phone line next to any line that is closed", () => {
    const fallback = alwaysOpenFallback();
    expect(fallback?.id).toBe(ALWAYS_OPEN_FALLBACK_ID);
    expect(fallback?.schedule?.kind).toBe("always");
    expect(fallback?.tel).toBe("0120-279-338");
  });

  it("shows no label for lines whose hours differ by region", () => {
    for (const id of ["fdma-7119", "kokoro-dial", "onestop-8891", "police-9110"]) {
      expect(describeAvailability(byId(id), at(14, 12)), id).toBeUndefined();
    }
  });
});
