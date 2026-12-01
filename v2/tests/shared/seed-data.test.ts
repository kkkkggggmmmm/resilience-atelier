// Task 4: the seed data in v2/data/shared/ keeps the compatibility and safety promises of tasks/todo.md.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { InterventionMapRow, SyntheticCaseId } from "../../src/clinician/model/types.ts";
import { compileDictionary, findForbiddenAssertions } from "../../src/shared/forbiddenPhrases.ts";
import {
  LEGACY_CARD_IDS,
  LEGACY_LIFE_THEMES,
  LEGACY_MATERIAL_IDS,
  PATIENT_SHELVES,
  RISK_TIERS,
} from "../../src/shared/ontology.ts";
import { parseForbiddenPhraseFile, parseModuleFile, parseSisterAppFile } from "../../src/shared/parse.ts";
import { validateInterventionMapRefs, validateModules } from "../../src/shared/validators.ts";

const readData = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../data/shared/${name}`, import.meta.url), "utf8"));

const moduleFile = parseModuleFile(readData("modules.json"));
const sisterAppFile = parseSisterAppFile(readData("sister-apps.json"));
const phraseFile = parseForbiddenPhraseFile(readData("forbidden-phrases.json"));
const modules = moduleFile.value.modules;
const registry = sisterAppFile.value;

describe("seed data files", () => {
  it("are well-formed JSON with no schema issue", () => {
    expect([...moduleFile.issues, ...sisterAppFile.issues, ...phraseFile.issues]).toEqual([]);
  });
});

describe("forbidden-phrases.json", () => {
  const compiled = compileDictionary(phraseFile.value);

  it("passes its own self-check (every example caught, every allowed sentence left alone)", () => {
    expect(compiled.ok ? [] : compiled.error).toEqual([]);
  });

  it.each(["必ず治る", "原因はセロトニン不足", "薬をやめてよい", "自己診断できる"])(
    "catches the example from tasks/todo.md 「%s」",
    (sentence) => {
      expect(compiled.ok && findForbiddenAssertions(sentence, compiled.value).length > 0).toBe(true);
    },
  );

  it("keeps every patient-facing sentence of the seed modules clear of it, even where rule 3 does not require that", () => {
    const sentences = modules.flatMap((module) => {
      const copy = module.patientCopy;
      return [copy.headline, copy.metaphor ?? "", copy.whenUseful, copy.whenNotToUse, ...copy.alternatives, ...copy.oneLiners].map(
        (sentence) => [module.id, sentence] as const,
      );
    });
    expect(sentences.length).toBeGreaterThan(100);
    const hits = sentences.filter(([, sentence]) => compiled.ok && findForbiddenAssertions(sentence, compiled.value).length > 0);
    expect(hits).toEqual([]);
  });

  it("covers efficacy, cause, medication decisions, self-diagnosis, safety guarantees and delaying care", () => {
    expect(new Set(phraseFile.value.phrases.map((phrase) => phrase.category))).toEqual(
      new Set(["efficacy_assertion", "etiology_assertion", "medication_decision", "self_diagnosis", "absolute_safety", "care_avoidance"]),
    );
  });
});

describe("sister-apps.json", () => {
  it("registers mi-practice for clinicians and sleep-atelier for both, neither live yet", () => {
    expect(registry.apps.map((app) => [app.appId, app.targetAudience, app.launchUrl])).toEqual([
      ["mi-practice", "clinician", undefined],
      ["sleep-atelier", "both", undefined],
    ]);
  });

  it("gives every app a boundary notice that says nothing personal is carried over", () => {
    for (const app of registry.apps) {
      expect(app.boundaryNotice).toMatch(/別の独立アプリ/u);
      expect(app.boundaryNotice).toMatch(/引き継がれません/u);
    }
  });
});

describe("modules.json", () => {
  it("passes the six rules with no issue", () => {
    const compiled = compileDictionary(phraseFile.value);
    expect(compiled.ok).toBe(true);
    if (compiled.ok) {
      expect(validateModules(modules, { dictionary: compiled.value, registry })).toEqual([]);
    }
  });

  it("covers all five shelves, three risk tiers, eight legacy themes, twelve cards and four materials", () => {
    expect(new Set(modules.map((module) => module.patientShelf))).toEqual(new Set(PATIENT_SHELVES));
    expect(new Set(modules.map((module) => module.riskTier))).toEqual(new Set(RISK_TIERS));
    expect(new Set(modules.flatMap((module) => module.legacyThemes))).toEqual(new Set(LEGACY_LIFE_THEMES));
    expect(new Set(modules.flatMap((module) => module.legacyCardIds ?? []))).toEqual(new Set(LEGACY_CARD_IDS));
    expect(new Set(modules.flatMap((module) => module.legacyMaterialIds ?? []))).toEqual(new Set(LEGACY_MATERIAL_IDS));
  });

  it("maps every legacy card to exactly one module, so the reverse lookup is unambiguous", () => {
    const cards = modules.flatMap((module) => module.legacyCardIds ?? []);
    expect(cards).toHaveLength(new Set(cards).size);
  });

  it("has the four consult-and-safety modules the clinician cases need, all TIER_3 on the care and safety shelf", () => {
    const required = ["mod-consult-severe-depression", "mod-consult-physical-check", "mod-safety-support", "mod-med-consult"];
    for (const id of required) {
      const module = modules.find((candidate) => candidate.id === id);
      expect(module?.riskTier, id).toBe("TIER_3_CONSULT_SAFETY_ONLY");
      expect(module?.patientShelf, id).toBe("care_safety");
      expect(module?.patientCopy.allowSelfPractice, id).toBe(false);
    }
  });

  it("records honestly that no medical review or reader check has been run", () => {
    expect(new Set(modules.map((module) => JSON.stringify(module.reviewStatus)))).toEqual(
      new Set([JSON.stringify({ medicalReview: "NOT_RUN", readerCheck: "NOT_RUN" })]),
    );
  });
});

describe("the clinician cases can point at the seed modules", () => {
  // A reference smoke test only: the real intervention maps arrive with the case content in Phase 2.
  const firstPriority: [SyntheticCaseId, string[], string[]][] = [
    ["C-01", ["mod-one-question", "mod-pause-reply"], []],
    ["C-02", ["mod-safety-support"], []],
    ["C-03", ["mod-consult-severe-depression"], []],
    ["C-04", ["mod-med-consult"], ["sleep-atelier", "mi-practice"]],
    ["C-05", ["mod-med-consult"], []],
    ["C-06", ["mod-consult-physical-check"], []],
    ["C-07", ["mod-med-consult"], ["mi-practice"]],
    ["C-08", ["mod-sound-seat", "mod-reschedule"], []],
    ["C-09", ["mod-short-visit", "mod-reschedule"], []],
    ["C-10", ["mod-safety-support"], []],
  ];
  const rows: InterventionMapRow[] = firstPriority.map(([caseId, patientModuleIds, sisterAppIds]) => ({
    caseId,
    layer: "baseline_clinical",
    priority: 1,
    ruleOutFirst: ["安全・身体・病相の確認"],
    patientModuleIds,
    sisterAppIds,
    reviseWhen: "経過が変わったとき",
  }));

  it("references only registered modules and apps, and starts C-03, C-06 and C-10 with TIER_3", () => {
    expect(validateInterventionMapRefs(rows, modules, registry)).toEqual([]);
  });
});
