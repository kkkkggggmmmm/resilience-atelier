// Task 2: the type contracts of spec/SPEC-shared-ontology.md (sections 2-4) and
// spec/SPEC-clinician-formulation-os.md (section 6.3). Lines marked @ts-expect-error are
// checked by `npm run typecheck`: if the type ever stops rejecting them, the check fails.
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  EVIDENCE_LEVELS,
  FORMULATION_LAYERS,
  SAFETY_FIRST_CASE_IDS,
  SYNTHETIC_CASE_IDS,
  type EvidenceLevel,
  type FormulationLayer,
  type InterventionMapRow,
  type LensCard,
  type SyntheticCaseSummary,
} from "../../src/clinician/model/types.ts";
import {
  LEGACY_CARD_IDS,
  LEGACY_LIFE_THEMES,
  LEGACY_MATERIAL_IDS,
  PATIENT_SHELVES,
  PERSONAL_RESOURCE_KINDS,
  RISK_TIERS,
  type ConsultSafetyModule,
  type LegacyLifeTheme,
  type PatientShelf,
  type PersonalResource,
  type RiskTier,
  type SelfSkillModule,
  type SharedModule,
} from "../../src/shared/ontology.ts";

const clinicianSpec = {
  layers: ["baseline_clinical"],
  disciplines: ["精神科症候学"],
  evidenceLevel: "L1_GUIDELINE_RCT",
  sourceIds: [],
  mechanismSummary: "概要",
  falsificationCheck: "反証条件",
  contraindications: [],
} as const;

const copy = {
  headline: "見出し",
  whenUseful: "役に立つ場面",
  whenNotToUse: "使わない場面",
  alternatives: ["休む"],
  oneLiners: ["相談に使える一文"],
} as const;

const common = {
  id: "mod-example",
  version: "0.1.0",
  patientShelf: "care_safety",
  legacyThemes: ["crisis_support"],
  clinicianSpec,
  sisterApps: [],
  reviewStatus: { medicalReview: "NOT_RUN", readerCheck: "NOT_RUN" },
} as const;

describe("clinician formulation types", () => {
  it("lists the four evidence levels and the baseline axis plus five layers", () => {
    expect(EVIDENCE_LEVELS).toEqual([
      "L1_GUIDELINE_RCT",
      "L2_OBSERVATIONAL_BASIC",
      "L3_WORKING_HYPOTHESIS",
      "L4_INTERPRETIVE_FRAME",
    ]);
    expect(FORMULATION_LAYERS).toEqual([
      "baseline_clinical",
      "L1_body_pharma",
      "L2_learning_cognition",
      "L3_decision_friction",
      "L4_relation_psychodynamic",
      "L5_evolution_ecology",
    ]);
    expectTypeOf<EvidenceLevel>().toEqualTypeOf<
      "L1_GUIDELINE_RCT" | "L2_OBSERVATIONAL_BASIC" | "L3_WORKING_HYPOTHESIS" | "L4_INTERPRETIVE_FRAME"
    >();
    expectTypeOf<FormulationLayer>().toEqualTypeOf<
      | "baseline_clinical"
      | "L1_body_pharma"
      | "L2_learning_cognition"
      | "L3_decision_friction"
      | "L4_relation_psychodynamic"
      | "L5_evolution_ecology"
    >();
  });

  it("names the ten synthetic cases and the three cases where safety comes first", () => {
    expect(SYNTHETIC_CASE_IDS).toEqual(["C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10"]);
    expect(SAFETY_FIRST_CASE_IDS).toEqual(["C-03", "C-06", "C-10"]);
  });

  it("requires the five mandatory items on every lens card", () => {
    expectTypeOf<LensCard>().toHaveProperty("evidenceLevel").toEqualTypeOf<EvidenceLevel>();
    expectTypeOf<LensCard>().toHaveProperty("groundedFactIds").toEqualTypeOf<readonly string[]>();
    expectTypeOf<LensCard>().toHaveProperty("falsificationCheck").toEqualTypeOf<string>();
    expectTypeOf<LensCard>().toHaveProperty("doNotOverclaim").toEqualTypeOf<string>();
  });

  it("marks case summaries as synthetic and gives intervention map rows the four columns", () => {
    expectTypeOf<SyntheticCaseSummary>().toHaveProperty("synthetic").toEqualTypeOf<true>();
    expectTypeOf<InterventionMapRow>().toHaveProperty("ruleOutFirst").toEqualTypeOf<readonly string[]>();
    expectTypeOf<InterventionMapRow>().toHaveProperty("patientModuleIds").toEqualTypeOf<readonly string[]>();
    expectTypeOf<InterventionMapRow>().toHaveProperty("sisterAppIds").toEqualTypeOf<readonly string[]>();
    expectTypeOf<InterventionMapRow>().toHaveProperty("reviseWhen").toEqualTypeOf<string>();
  });
});

describe("shared ontology types", () => {
  it("lists the five shelves, three risk tiers, eight legacy themes, twelve cards and four materials", () => {
    expect(PATIENT_SHELVES).toEqual(["body_foundation", "mind_space", "relation_boundary", "action_friction", "care_safety"]);
    expect(RISK_TIERS).toEqual(["TIER_1_SELF_SKILL", "TIER_2_CONDITIONAL_SKILL", "TIER_3_CONSULT_SAFETY_ONLY"]);
    expect(LEGACY_LIFE_THEMES).toEqual([
      "body_capacity",
      "emotion_attention",
      "self_view",
      "relation_boundary",
      "joy_meaning",
      "environment_system",
      "avoidance_memory",
      "crisis_support",
    ]);
    expect(LEGACY_CARD_IDS).toEqual([
      "pause",
      "one-question",
      "describe",
      "ask-wish",
      "make-rest",
      "short-visit",
      "sound-seat",
      "ask-line",
      "company",
      "compare",
      "reschedule",
      "support",
    ]);
    expect(LEGACY_MATERIAL_IDS).toEqual(["facts", "fit", "cost", "medication"]);
    expect(PERSONAL_RESOURCE_KINDS).toEqual(["habit", "person", "place", "joy", "system"]);
    expectTypeOf<PatientShelf>().toEqualTypeOf<
      "body_foundation" | "mind_space" | "relation_boundary" | "action_friction" | "care_safety"
    >();
    expectTypeOf<RiskTier>().toEqualTypeOf<
      "TIER_1_SELF_SKILL" | "TIER_2_CONDITIONAL_SKILL" | "TIER_3_CONSULT_SAFETY_ONLY"
    >();
    expectTypeOf<LegacyLifeTheme>().toEqualTypeOf<(typeof LEGACY_LIFE_THEMES)[number]>();
  });

  it("lets a TIER_1 or TIER_2 module allow self practice", () => {
    const skill = { ...common, riskTier: "TIER_1_SELF_SKILL", patientCopy: { ...copy, allowSelfPractice: true } } as const;
    const module: SharedModule = skill;
    expectTypeOf(skill).toExtend<SelfSkillModule>();
    expect(module.patientCopy.allowSelfPractice).toBe(true);
  });

  it("refuses, at compile time, a TIER_3 module that allows self practice", () => {
    const consult = {
      ...common,
      riskTier: "TIER_3_CONSULT_SAFETY_ONLY",
      patientCopy: { ...copy, allowSelfPractice: false },
    } as const;
    const accepted: ConsultSafetyModule = consult;
    expectTypeOf<ConsultSafetyModule["patientCopy"]["allowSelfPractice"]>().toEqualTypeOf<false>();

    const practising = {
      ...common,
      riskTier: "TIER_3_CONSULT_SAFETY_ONLY",
      patientCopy: { ...copy, allowSelfPractice: true },
    } as const;
    // @ts-expect-error TIER_3 is consult and safety only: allowSelfPractice must be false
    const rejected: SharedModule = practising;
    expect([accepted.riskTier, rejected.riskTier]).toEqual(["TIER_3_CONSULT_SAFETY_ONLY", "TIER_3_CONSULT_SAFETY_ONLY"]);
  });

  it("keeps PersonalResource apart from supervised modules: it can never carry clinicianSpec", () => {
    const resource = {
      id: "res-1",
      origin: "personal_resource",
      kind: "joy",
      title: "好きな曲の一番だけ聴く",
      whenUseful: "朝、動き出す前",
      updatedAt: 0,
    } as const;
    const accepted: PersonalResource = resource;
    expectTypeOf<PersonalResource["origin"]>().toEqualTypeOf<"personal_resource">();

    const withSpec = { ...resource, clinicianSpec };
    // @ts-expect-error a PersonalResource must never carry clinicianSpec
    const rejected: PersonalResource = withSpec;

    const withEvidence = { ...resource, evidenceLevel: "L1_GUIDELINE_RCT" as const };
    // @ts-expect-error a PersonalResource has no evidence level either
    const alsoRejected: PersonalResource = withEvidence;

    // @ts-expect-error a supervised module is not a personal resource
    const notAResource: PersonalResource = { ...common, riskTier: "TIER_1_SELF_SKILL", patientCopy: { ...copy, allowSelfPractice: true } };

    expect([accepted.origin, rejected.origin, alsoRejected.origin, notAResource.origin]).toHaveLength(4);
  });
});
