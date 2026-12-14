// Task 10: the content rules of validate:content (spec/SPEC-clinician-formulation-os.md §3, §4.3, §5, §6.5).
// The fixture is fully valid; each test breaks one thing and expects exactly that rule to fire.
import { describe, expect, it } from "vitest";
import { checkContent, type ContentSources } from "../../src/clinician/model/contentCheck.ts";
import type { ContentRuleId } from "../../src/clinician/model/contentIssues.ts";
import { deleteAt, getArrayAt, getAt, setAt, validAnimations, validCase, validContent, validSources } from "./contentFixture.ts";

const only = { requiredCaseIds: ["C-01"] as const };
const run = (content: ContentSources) => checkContent(content, only);
const rulesOf = (content: ContentSources): ContentRuleId[] => run(content).issues.map((found) => found.rule);

/** Clone the valid case, change it, and return the rules that fire. */
function breakCase(change: (raw: Record<string, unknown>) => void): ContentRuleId[] {
  const raw = validCase();
  change(raw);
  return rulesOf(validContent(raw));
}

/** Change one value of the valid case (path like "lenses.0.summary"). */
const setCase = (path: string, value: unknown): ContentRuleId[] =>
  breakCase((raw) => {
    setAt(raw, path, value);
  });

/** Remove one item of the valid case. */
const deleteCase = (path: string): ContentRuleId[] =>
  breakCase((raw) => {
    deleteAt(raw, path);
  });

describe("checkContent on valid content", () => {
  it("finds no problems and summarises the case honestly", () => {
    const report = run(validContent());
    expect(report.issues).toEqual([]);
    expect(report.summary.cases).toEqual([
      expect.objectContaining({ id: "C-01", lenses: 5, topics: 2, medicalReview: "NOT_RUN", readerCheck: "NOT_RUN" }),
    ]);
    expect(report.summary.animations).toBe(5);
  });

  it("requires all ten V1 cases (V1a + V1b) by default", () => {
    const missing = checkContent(validContent()).issues.filter((found) => found.rule === "COVERAGE").map((found) => found.target);
    expect(missing).toEqual(["C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10"]);
  });

  it("rejects a batch mismatch between case ID and V1a/V1b batch", () => {
    expect(setCase("batch", "V1b")).toEqual(["SCHEMA"]);
  });
});

describe("SCHEMA and C1: required lens items", () => {
  it("reports a missing lens item as C1", () => {
    expect(deleteCase("lenses.0.doNotOverclaim")).toEqual(["C1_LENS_REQUIRED_FIVE"]);
    expect(setCase("lenses.1.groundedFactIds", [])).toEqual(["C1_LENS_REQUIRED_FIVE"]);
    expect(setCase("lenses.2.evidenceLevel", "L5")).toEqual(["C1_LENS_REQUIRED_FIVE"]);
  });

  it("rejects placeholder or too-short required text", () => {
    expect(setCase("lenses.0.summary", "TODO")).toEqual(["C1_LENS_REQUIRED_FIVE"]);
    expect(setCase("lenses.0.nextQuestion", "なぜ？")).toEqual(["C1_LENS_REQUIRED_FIVE"]);
  });

  it("reports unknown keys, a non-synthetic case, a file name mismatch and duplicate IDs as SCHEMA", () => {
    expect(setCase("patientName", "実在の人")).toEqual(["SCHEMA"]);
    expect(setCase("synthetic", false)).toEqual(["SCHEMA"]);
    expect(setCase("facts.1.id", "F01")).toContain("SCHEMA");
    const report = run({ ...validContent(), cases: [{ fileName: "C-02.json", raw: validCase() }] });
    expect(report.issues.map((found) => found.message).join("")).toContain("ファイル名");
  });

  it("has no field for a correct answer in the self-check (no scoring)", () => {
    expect(setCase("selfCheck.ruleOutOptions.0.correct", true)).toEqual(["SCHEMA"]);
  });
});

describe("C2: fact grounding", () => {
  it("rejects references to facts the case does not contain", () => {
    expect(setCase("lenses.0.groundedFactIds", ["F01", "F99"])).toEqual(["C2_FACT_GROUNDING"]);
    expect(setCase("conference.topics.0.fixedDebate.turns.0.factIds", ["F42"])).toEqual(["C2_FACT_GROUNDING"]);
    expect(setCase("baseline.safety.0.factIds", ["F77"])).toEqual(["C2_FACT_GROUNDING"]);
  });

  it("rejects fact IDs written inside the text when the fact does not exist", () => {
    expect(setCase("lenses.0.summary", "睡眠の乱れ（F12）が意欲を下げている可能性。")).toEqual(["C2_FACT_GROUNDING"]);
  });

  it("needs evidence for what the case is said to show", () => {
    expect(setCase("baseline.symptoms.0.factIds", [])).toEqual(["C2_FACT_GROUNDING"]);
  });
});

describe("C3: evidence ledger", () => {
  it("rejects sources missing from the ledger, in lenses and in the baseline", () => {
    expect(setCase("lenses.1.sourceIds", ["src-unknown"])).toEqual(["C3_SOURCE_LEDGER"]);
    expect(setCase("baseline.sourceIds", ["src-unknown"])).toEqual(["C3_SOURCE_LEDGER"]);
  });

  it("requires a guideline, systematic review or RCT behind an L1 lens", () => {
    expect(setCase("lenses.0.sourceIds", ["src-test-theory"])).toEqual(["C3_SOURCE_LEDGER"]);
  });

  it("checks the ledger's own shape", () => {
    const sources = validSources();
    setAt(sources, "sources.0.url", "http://insecure.example.org");
    expect(rulesOf({ ...validContent(), sources })).toContain("SCHEMA");
  });
});

describe("C4: rules per evidence level", () => {
  it("requires a competing hypothesis for L3 and L4", () => {
    expect(deleteCase("lenses.2.competingHypothesis")).toEqual(["C4_EVIDENCE_LEVEL_RULES"]);
    expect(deleteCase("lenses.3.competingHypothesis")).toEqual(["C4_EVIDENCE_LEVEL_RULES"]);
  });
});

describe("C5: the baseline axis comes first", () => {
  it("needs a baseline row at the first priority of the intervention map", () => {
    expect(setCase("interventionMap.0.priority", 4)).toEqual(["C5_BASELINE_PRIORITY"]);
  });

  it("keeps safetyFirst in line with the safety-first case list", () => {
    expect(setCase("safetyFirst", true)).toEqual(["C5_BASELINE_PRIORITY"]);
  });

  it.each([
    ["C-03", "V1a"],
    ["C-06", "V1b"],
    ["C-10", "V1b"],
  ] as const)("starts safety-first case %s with a TIER_3 module", (caseId, batch) => {
    const raw = validCase();
    setAt(raw, "id", caseId);
    setAt(raw, "batch", batch);
    setAt(raw, "safetyFirst", true);
    setAt(raw, "interventionMap.0.patientModuleIds", ["mod-compare-guess"]);
    const report = checkContent({ ...validContent(raw), cases: [{ fileName: `${caseId}.json`, raw }] }, { requiredCaseIds: [caseId] });
    expect(report.issues.map((found) => found.rule)).toEqual(["C5_BASELINE_PRIORITY"]);
  });
});

describe("C6: references", () => {
  it("rejects unknown patient modules, sister apps and figures", () => {
    expect(setCase("interventionMap.1.patientModuleIds", ["mod-unknown"])).toEqual(["C6_REFERENCE_INTEGRITY"]);
    expect(setCase("interventionMap.2.sisterAppIds", ["unknown-app"])).toEqual(["C6_REFERENCE_INTEGRITY"]);
    const animations = validAnimations();
    setAt(animations, "animations", getArrayAt(animations, "animations").slice(0, 4));
    expect(new Set(rulesOf({ ...validContent(), animations }))).toEqual(new Set(["C6_REFERENCE_INTEGRITY", "COVERAGE"]));
  });

  // B-14: 「この症例には当てはめない例」として置く図（contrastAnimationIds）も参照として数え、同じ図の二重の置き方を止める。
  const moveToContrast = (raw: Record<string, unknown>): void => {
    deleteAt(raw, "lenses.4.animationIds");
    setAt(raw, "lenses.4.contrastAnimationIds", ["anim-smoke-detector"]);
  };

  it("counts a figure placed only as a contrast example towards coverage", () => {
    expect(breakCase(moveToContrast)).toEqual([]);
    // 当てはめない例としても置かなければ、どのレンズからも起動されない図になる（上の確認が空振りでない証拠）
    expect(deleteCase("lenses.4.animationIds")).toEqual(["COVERAGE"]);
  });

  it("rejects a contrast figure that is not registered, and one placed both as applied and as contrast", () => {
    const raw = validCase();
    moveToContrast(raw);
    const animations = validAnimations();
    setAt(
      animations,
      "animations",
      getArrayAt(animations, "animations").filter((item) => getAt(item, "id") !== "anim-smoke-detector"),
    );
    expect(new Set(rulesOf({ ...validContent(raw), animations }))).toEqual(new Set(["C6_REFERENCE_INTEGRITY", "COVERAGE"]));

    expect(setCase("lenses.4.contrastAnimationIds", ["anim-smoke-detector"])).toEqual(["C6_REFERENCE_INTEGRITY"]);
    const overlap = validCase();
    setAt(overlap, "lenses.4.contrastAnimationIds", ["anim-smoke-detector"]);
    expect(run(validContent(overlap)).issues.map((found) => found.path)).toEqual(["lenses[4].contrastAnimationIds[0]"]);
  });
});

describe("C7 and C8: no prescriptions, no diagnostic certainty", () => {
  it("rejects doses, generic drug names and prescribing directives anywhere, facts included", () => {
    expect(setCase("facts.3.text", "気分安定薬を 400mg 服用している。")).toEqual(["C7_NO_PRESCRIBING"]);
    expect(setCase("lenses.0.summary", "クエチアピンの鎮静が意欲低下に重なっている可能性。")).toEqual(["C7_NO_PRESCRIBING"]);
    expect(setCase("interventionMap.1.reviseWhen", "改善しなければ抗うつ薬は増量すべきである。")).toEqual(["C7_NO_PRESCRIBING"]);
  });

  it("rejects diagnostic certainty outside the facts, but allows a past diagnosis written as a fact", () => {
    expect(setCase("lenses.1.summary", "この経過は強迫症と診断できる状態である。")).toEqual(["C8_NO_DIAGNOSTIC_CERTAINTY"]);
    expect(setCase("conference.topics.0.fixedDebate.tensions", ["間違いなく不安症である。"])).toEqual(["C8_NO_DIAGNOSTIC_CERTAINTY"]);
    expect(getAt(validCase(), "facts.5.text")).toContain("と診断された");
    expect(run(validContent()).issues).toEqual([]);
  });

  it("checks the figures too", () => {
    const animations = validAnimations();
    setAt(animations, "animations.0.steps.0", "リチウムを加えると曲線が下がる。");
    expect(rulesOf({ ...validContent(), animations })).toEqual(["C7_NO_PRESCRIBING"]);
  });
});

describe("C9: figures", () => {
  /** Change one value of the first figure (path relative to it, like "params.0.min"). */
  const setAnimation = (path: string, value: unknown): ContentRuleId[] => {
    const animations = validAnimations();
    setAt(animations, `animations.0.${path}`, value);
    return rulesOf({ ...validContent(), animations });
  };

  it("checks the parameter range and the model notice", () => {
    expect(setAnimation("params.0.min", 20)).toEqual(["C9_ANIMATION"]);
    expect(setAnimation("params.0.default", 11)).toEqual(["C9_ANIMATION"]);
    expect(setAnimation("params.0.step", 0)).toEqual(["C9_ANIMATION"]);
    expect(setAnimation("modelNotice", "実際の患者さんの経過です。")).toEqual(["C9_ANIMATION"]);
  });

  it("keeps figures between 15 and 30 seconds with one or two parameters", () => {
    expect(setAnimation("durationSeconds", 45)).toEqual(["SCHEMA"]);
    expect(setAnimation("params", [])).toEqual(["SCHEMA"]);
  });
});

describe("C10: review status is never claimed without a record", () => {
  it("rejects APPROVED or OBSERVED without a record, and a record next to NOT_RUN", () => {
    expect(setCase("reviewStatus.medicalReview", "APPROVED")).toEqual(["C10_REVIEW_RECORD"]);
    expect(setCase("reviewStatus.readerCheck", "OBSERVED")).toEqual(["C10_REVIEW_RECORD"]);
    expect(setCase("reviewStatus.medicalReviewRecord", { reviewedOn: "2026-12-03", reviewerRole: "精神科専門医" })).toEqual([
      "C10_REVIEW_RECORD",
    ]);
  });

  it("accepts APPROVED with a record", () => {
    expect(
      setCase("reviewStatus", {
        medicalReview: "APPROVED",
        readerCheck: "NOT_RUN",
        medicalReviewRecord: { reviewedOn: "2026-12-03", reviewerRole: "精神科専門医" },
      }),
    ).toEqual([]);
  });
});

describe("COVERAGE", () => {
  it("needs all five layers, all five brief sections and three perspectives per debate", () => {
    expect(setCase("lenses.4.layer", "L4_relation_psychodynamic")).toEqual(["COVERAGE"]);
    expect(
      breakCase((raw) => {
        setAt(raw, "facts.4.section", "chief_complaint");
        setAt(raw, "facts.5.section", "chief_complaint");
      }),
    ).toEqual(["COVERAGE"]);
    expect(setCase("conference.topics.0.fixedDebate.turns.2.perspective", "symptom_pharma")).toEqual(["COVERAGE"]);
  });

  it("needs every figure to be launched from some lens", () => {
    expect(deleteCase("lenses.4.animationIds")).toEqual(["COVERAGE"]);
  });
});
