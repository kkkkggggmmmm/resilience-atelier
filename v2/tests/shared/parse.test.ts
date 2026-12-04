// Task 4: reading the seed JSON files safely. Malformed data is reported as SCHEMA issues
// (and never crashes); well-formed data comes back typed, ready for the six rules.
import { describe, expect, it } from "vitest";
import { parseForbiddenPhraseFile, parseModuleFile, parseSisterAppFile } from "../../src/shared/parse.ts";
import type { OntologyIssue } from "../../src/shared/issues.ts";

const keys = (issues: readonly OntologyIssue[]): string[] => issues.map((issue) => `${issue.rule} ${issue.target} ${issue.path}`);

const rawModule = {
  id: "mod-pause-reply",
  version: "0.1.0",
  riskTier: "TIER_1_SELF_SKILL",
  patientShelf: "relation_boundary",
  legacyThemes: ["relation_boundary"],
  legacyCardIds: ["pause"],
  clinicianSpec: {
    layers: ["L2_learning_cognition"],
    disciplines: ["認知行動療法"],
    evidenceLevel: "L3_WORKING_HYPOTHESIS",
    sourceIds: [],
    mechanismSummary: "概要",
    falsificationCheck: "反証条件",
    contraindications: [],
  },
  patientCopy: {
    headline: "返事は、確かめてからでいい",
    whenUseful: "すぐ答えられないとき",
    whenNotToUse: "急ぎの安全確認のとき",
    alternatives: ["今は見送る"],
    oneLiners: ["確認して、午後にお返事します。"],
    allowSelfPractice: true,
  },
  sisterApps: [],
  reviewStatus: { medicalReview: "NOT_RUN", readerCheck: "NOT_RUN" },
};
const moduleFile = (modules: unknown[]): unknown => ({ version: "0.1.0", description: "test", modules });
const withPatch = (patch: Record<string, unknown>): unknown => ({ ...rawModule, ...patch });

describe("parseModuleFile", () => {
  it("returns typed modules and no issue for well-formed data", () => {
    const parsed = parseModuleFile(moduleFile([rawModule]));
    expect(parsed.issues).toEqual([]);
    expect(parsed.value.modules.map((module) => module.id)).toEqual(["mod-pause-reply"]);
    expect(parsed.value.version).toBe("0.1.0");
  });

  it.each([
    ["a missing headline", withPatch({ patientCopy: { ...rawModule.patientCopy, headline: undefined } }), "patientCopy.headline"],
    ["an unknown risk tier", withPatch({ riskTier: "TIER_4" }), "riskTier"],
    ["an unknown shelf", withPatch({ patientShelf: "kitchen" }), "patientShelf"],
    ["an unknown evidence level", withPatch({ clinicianSpec: { ...rawModule.clinicianSpec, evidenceLevel: "L5" } }), "clinicianSpec.evidenceLevel"],
    ["an unknown layer", withPatch({ clinicianSpec: { ...rawModule.clinicianSpec, layers: ["L6_cosmos"] } }), "clinicianSpec.layers[0]"],
    ["no layer", withPatch({ clinicianSpec: { ...rawModule.clinicianSpec, layers: [] } }), "clinicianSpec.layers"],
    ["an unknown legacy card", withPatch({ legacyCardIds: ["unknown-card"] }), "legacyCardIds[0]"],
    ["an unknown legacy material", withPatch({ legacyMaterialIds: ["comic"] }), "legacyMaterialIds[0]"],
    ["no legacy theme", withPatch({ legacyThemes: [] }), "legacyThemes"],
    ["a version that is not x.y.z", withPatch({ version: "v1" }), "version"],
    ["an id that is not kebab-case", withPatch({ id: "Mod_Pause" }), "id"],
    ["a misspelt key", withPatch({ patientcopy: {} }), "patientcopy"],
    ["a non-boolean allowSelfPractice", withPatch({ patientCopy: { ...rawModule.patientCopy, allowSelfPractice: "yes" } }), "patientCopy.allowSelfPractice"],
    ["a null launchUrl", withPatch({ sisterApps: [{ appId: "sleep-atelier", displayName: "Sleep アトリエ", targetAudience: "both", topicSlug: "sleep-rhythm", boundaryNotice: "別の独立アプリを開きます。", launchUrl: null }] }), "sisterApps[0].launchUrl"],
    ["an unknown review status", withPatch({ reviewStatus: { medicalReview: "LOOKS_FINE", readerCheck: "NOT_RUN" } }), "reviewStatus.medicalReview"],
  ])("reports %s as a SCHEMA issue and leaves the module out", (_label, raw, path) => {
    const parsed = parseModuleFile(moduleFile([raw]));
    expect(keys(parsed.issues)).toContain(`SCHEMA ${(raw as { id: string }).id} ${path}`);
    expect(parsed.value.modules).toEqual([]);
  });

  it("does not crash on data that is not a module file at all", () => {
    for (const raw of [null, 42, "modules", [], { version: "0.1.0" }, { version: "0.1.0", modules: "none" }]) {
      const parsed = parseModuleFile(raw);
      expect(parsed.issues.length).toBeGreaterThan(0);
      expect(parsed.issues.every((issue) => issue.rule === "SCHEMA")).toBe(true);
      expect(parsed.value.modules).toEqual([]);
    }
  });

  it("names a module without a usable id by its position", () => {
    expect(keys(parseModuleFile(moduleFile([{ ...rawModule, id: 7 }])).issues)).toContain("SCHEMA modules[0] id");
  });
});

describe("parseSisterAppFile", () => {
  const app = {
    appId: "sleep-atelier",
    displayName: "Sleep アトリエ",
    targetAudience: "both",
    description: "睡眠と生活リズムの実践",
    boundaryNotice: "別の独立アプリを開きます。入力内容や個人記録は引き継がれません。",
    topics: [{ topicSlug: "sleep-rhythm", label: "睡眠と生活リズム" }],
  };

  it("returns the registry for well-formed data", () => {
    const parsed = parseSisterAppFile({ version: "0.1.0", description: "test", apps: [app] });
    expect(parsed.issues).toEqual([]);
    expect(parsed.value.apps.map((entry) => entry.appId)).toEqual(["sleep-atelier"]);
  });

  it.each([
    ["a duplicate app", [app, app], "sleep-atelier", "appId"],
    ["an app without topics", [{ ...app, topics: [] }], "sleep-atelier", "topics"],
    ["an unknown audience", [{ ...app, targetAudience: "everyone" }], "sleep-atelier", "targetAudience"],
    ["a duplicate topic", [{ ...app, topics: [app.topics[0], app.topics[0]] }], "sleep-atelier", "topics[1].topicSlug"],
  ])("reports %s", (_label, apps, target, path) => {
    expect(keys(parseSisterAppFile({ version: "0.1.0", apps }).issues)).toContain(`SCHEMA ${target} ${path}`);
  });
});

describe("parseForbiddenPhraseFile", () => {
  const phrase = {
    id: "cure-guarantee",
    category: "efficacy_assertion",
    pattern: "必ず治",
    description: "治療効果の断定",
    mustMatch: ["必ず治ります"],
    mustNotMatch: ["必ず治るとは限りません"],
  };

  it("returns the dictionary for well-formed data", () => {
    const parsed = parseForbiddenPhraseFile({ version: "0.1.0", description: "test", phrases: [phrase] });
    expect(parsed.issues).toEqual([]);
    expect(parsed.value.phrases.map((entry) => entry.id)).toEqual(["cure-guarantee"]);
  });

  it.each([
    ["an unknown category", { ...phrase, category: "rudeness" }, "category"],
    ["missing examples", { ...phrase, mustMatch: undefined }, "mustMatch"],
    ["an empty pattern", { ...phrase, pattern: "" }, "pattern"],
  ])("reports %s", (_label, raw, path) => {
    expect(keys(parseForbiddenPhraseFile({ version: "0.1.0", phrases: [raw] }).issues)).toContain(`SCHEMA cure-guarantee ${path}`);
  });
});
