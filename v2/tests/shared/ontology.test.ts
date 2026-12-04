// Task 3: the six automatic checks of spec/SPEC-shared-ontology.md section 6.3.
// Each rule is shown to fail on violating data and to stay silent on valid data.
import { describe, expect, it } from "vitest";
import type { InterventionMapRow } from "../../src/clinician/model/types.ts";
import { buildExternalPayload } from "../../src/shared/externalPayload.ts";
import {
  compileDictionary,
  findForbiddenAssertions,
  type CompiledDictionary,
  type ForbiddenPhrase,
  type ForbiddenPhraseDictionary,
} from "../../src/shared/forbiddenPhrases.ts";
import type { SisterAppLink, SisterAppRegistry } from "../../src/shared/ontology.ts";
import {
  ONTOLOGY_RULES,
  validateInterventionMapRefs,
  validateModules,
  validatePersonalResourceBoundary,
  validateSisterAppLink,
  type OntologyIssue,
  type UncheckedModule,
} from "../../src/shared/validators.ts";

// ------------------------------------------------------------------ fixtures
const NOTICE = "別の独立アプリを開きます。入力内容や個人記録は引き継がれません。";

const registry: SisterAppRegistry = {
  version: "test",
  apps: [
    {
      appId: "sleep-atelier",
      displayName: "Sleep アトリエ",
      targetAudience: "both",
      description: "睡眠と生活リズムの実践",
      boundaryNotice: NOTICE,
      topics: [{ topicSlug: "sleep-rhythm", label: "睡眠と生活リズム" }],
    },
    {
      appId: "mi-practice",
      displayName: "MI practice",
      targetAudience: "clinician",
      description: "動機づけ面接の実践（医療者向け）",
      boundaryNotice: NOTICE,
      topics: [{ topicSlug: "ambivalence", label: "両価性を扱う対話" }],
    },
  ],
};

const sleepLink: SisterAppLink = {
  appId: "sleep-atelier",
  displayName: "Sleep アトリエ",
  targetAudience: "both",
  topicSlug: "sleep-rhythm",
  boundaryNotice: NOTICE,
};
const miLink: SisterAppLink = {
  appId: "mi-practice",
  displayName: "MI practice",
  targetAudience: "clinician",
  topicSlug: "ambivalence",
  boundaryNotice: NOTICE,
};

const curePhrase: ForbiddenPhrase = {
  id: "cure-guarantee",
  category: "efficacy_assertion",
  pattern: "(?:必ず|絶対に?|確実に)(?:治(?!療)|なお[らりるれろ]|良くな|よくな)",
  description: "治療効果の断定",
  mustMatch: ["必ず治ります", "絶対よくなる"],
  mustNotMatch: ["必ず治るとは限りません", "必ず治療の相談をしてください"],
};

const dictionarySource: ForbiddenPhraseDictionary = {
  version: "test",
  phrases: [
    curePhrase,
    {
      id: "serotonin-cause",
      category: "etiology_assertion",
      pattern: "原因はセロトニン不足|セロトニン不足が原因",
      description: "病因の断定",
      mustMatch: ["原因はセロトニン不足です"],
      mustNotMatch: ["原因はセロトニン不足だけとは言えません"],
    },
    {
      id: "stop-medication",
      category: "medication_decision",
      pattern: "薬[をは](?:自分の判断で)?(?:やめ|止め|減らし)て(?:も)?(?:よい|良い|いい|大丈夫)",
      description: "服薬の自己判断の勧め",
      mustMatch: ["薬をやめてよい", "薬を自分の判断でやめてもいいです"],
      mustNotMatch: ["薬をやめてよいかどうかは、主治医と決めます"],
    },
    {
      id: "self-diagnosis",
      category: "self_diagnosis",
      pattern: "(?:自己診断|自分で診断)(?:が|は)?でき",
      description: "自己診断の勧め",
      mustMatch: ["自己診断できる"],
      mustNotMatch: ["自己診断できるものではありません"],
    },
  ],
};

function compiled(source: ForbiddenPhraseDictionary): CompiledDictionary {
  const result = compileDictionary(source);
  if (!result.ok) {
    throw new Error(`test dictionary does not compile: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}
const dictionary = compiled(dictionarySource);
const ctx = { dictionary, registry };

const tier1: UncheckedModule = {
  id: "mod-pause-reply",
  version: "0.1.0",
  riskTier: "TIER_1_SELF_SKILL",
  patientShelf: "relation_boundary",
  legacyThemes: ["relation_boundary"],
  legacyCardIds: ["pause"],
  clinicianSpec: {
    layers: ["L2_learning_cognition", "L3_decision_friction"],
    disciplines: ["認知行動療法"],
    evidenceLevel: "L3_WORKING_HYPOTHESIS",
    sourceIds: [],
    mechanismSummary: "即答の圧力を下げ、確認の時間を確保する",
    falsificationCheck: "保留しても負担が下がらない場合は別の仮説を検討する",
    contraindications: [],
  },
  patientCopy: {
    headline: "返事は、確かめてからでいい",
    whenUseful: "その場ですぐ答えられないとき",
    whenNotToUse: "急ぎの安全確認を頼まれたとき",
    alternatives: ["その場で短く答える"],
    oneLiners: ["確認して、午後にお返事します。"],
    allowSelfPractice: true,
  },
  sisterApps: [],
  reviewStatus: { medicalReview: "NOT_RUN", readerCheck: "NOT_RUN" },
};

const tier2: UncheckedModule = {
  ...tier1,
  id: "mod-ask-wish",
  riskTier: "TIER_2_CONDITIONAL_SKILL",
  legacyCardIds: ["ask-wish"],
  patientCopy: {
    ...tier1.patientCopy,
    headline: "頼みたいことを、ひとつだけ伝える",
    whenNotToUse: "相手から威圧や暴力を受けているとき",
    alternatives: ["今は見送る", "信頼できる人に先に相談する"],
  },
};

const tier3: UncheckedModule = {
  ...tier1,
  id: "mod-med-consult",
  riskTier: "TIER_3_CONSULT_SAFETY_ONLY",
  patientShelf: "care_safety",
  legacyThemes: ["crisis_support"],
  legacyCardIds: [],
  legacyMaterialIds: ["medication"],
  clinicianSpec: { ...tier1.clinicianSpec, layers: ["baseline_clinical", "L1_body_pharma"], evidenceLevel: "L1_GUIDELINE_RCT" },
  patientCopy: {
    headline: "薬のことは、ひとりで決めずに相談する",
    whenUseful: "薬の飲み心地や続け方に迷いがあるとき",
    whenNotToUse: "薬を自分で増やす・減らす・やめる判断の材料にはしない",
    alternatives: ["主治医に相談する", "薬剤師に相談する"],
    oneLiners: ["眠気が強くて日中がつらいです。薬のことで相談できますか。"],
    allowSelfPractice: false,
  },
  sisterApps: [miLink],
};

const withCopy = (module: UncheckedModule, copy: Partial<UncheckedModule["patientCopy"]>): UncheckedModule => ({
  ...module,
  patientCopy: { ...module.patientCopy, ...copy },
});
const keys = (issues: readonly OntologyIssue[]): string[] => issues.map((issue) => `${issue.rule} ${issue.target} ${issue.path}`);
const ruleTargets = (issues: readonly OntologyIssue[]): string[] => issues.map((issue) => `${issue.rule} ${issue.target}`);

// ------------------------------------------------------------------ the rules
describe("valid data", () => {
  it("raises no issue for well-formed TIER_1, TIER_2 and TIER_3 modules", () => {
    expect(validateModules([tier1, tier2, tier3, { ...tier1, id: "mod-make-rest", sisterApps: [sleepLink] }], ctx)).toEqual([]);
  });

  it("names every rule in plain language for people and CI logs", () => {
    expect(Object.keys(ONTOLOGY_RULES)).toEqual(
      expect.arrayContaining([
        "R1_TIER3_SELF_PRACTICE",
        "R2_TIER2_SAFETY_COPY",
        "R3_FORBIDDEN_ASSERTION",
        "R4_SISTER_APP_LINK",
        "R5_REFERENCE_INTEGRITY",
        "R6_PERSONAL_RESOURCE_BOUNDARY",
      ]),
    );
  });
});

describe("rule 1: a TIER_3 module offers no self practice", () => {
  it("fails when a TIER_3 module allows self practice", () => {
    const issues = validateModules([withCopy(tier3, { allowSelfPractice: true })], ctx);
    expect(keys(issues)).toEqual(["R1_TIER3_SELF_PRACTICE mod-med-consult patientCopy.allowSelfPractice"]);
    expect(issues[0]?.message).toMatch(/TIER_3/);
  });

  it("fails when a TIER_3 module links a practice app that patients would use", () => {
    const issues = validateModules([{ ...tier3, sisterApps: [sleepLink] }], ctx);
    expect(keys(issues)).toEqual(["R1_TIER3_SELF_PRACTICE mod-med-consult sisterApps[0]"]);
  });

  it("accepts a TIER_3 module with self practice off and a clinician-only app", () => {
    expect(validateModules([tier3], ctx)).toEqual([]);
  });
});

describe("rule 2: a TIER_2 module always says when not to use it and what to do instead", () => {
  it.each([
    ["an empty whenNotToUse", { whenNotToUse: "" }, "patientCopy.whenNotToUse"],
    ["a blank whenNotToUse", { whenNotToUse: "  　" }, "patientCopy.whenNotToUse"],
    ["no alternatives", { alternatives: [] }, "patientCopy.alternatives"],
    ["a blank alternative", { alternatives: ["休む", " "] }, "patientCopy.alternatives[1]"],
  ])("fails with %s", (_label, copy, path) => {
    expect(keys(validateModules([withCopy(tier2, copy)], ctx))).toEqual([`R2_TIER2_SAFETY_COPY mod-ask-wish ${path}`]);
  });

  it("accepts a TIER_2 module with both", () => {
    expect(validateModules([tier2], ctx)).toEqual([]);
  });
});

describe("rule 3: L3/L4 and TIER_3 patient copy makes no forbidden assertion", () => {
  it("fails on a cure guarantee in an L3 module's headline", () => {
    const issues = validateModules([withCopy(tier1, { headline: "続ければ必ず治ります" })], ctx);
    expect(keys(issues)).toEqual(["R3_FORBIDDEN_ASSERTION mod-pause-reply patientCopy.headline"]);
    expect(issues[0]?.message).toContain("cure-guarantee");
  });

  it("fails on a causal claim in an L4 module's metaphor", () => {
    const l4: UncheckedModule = {
      ...tier1,
      clinicianSpec: { ...tier1.clinicianSpec, evidenceLevel: "L4_INTERPRETIVE_FRAME" },
    };
    const issues = validateModules([withCopy(l4, { metaphor: "落ち込みの原因はセロトニン不足です" })], ctx);
    expect(keys(issues)).toEqual(["R3_FORBIDDEN_ASSERTION mod-pause-reply patientCopy.metaphor"]);
  });

  it("fails on medication advice in a TIER_3 module even when its evidence level is L1", () => {
    const issues = validateModules([withCopy(tier3, { oneLiners: ["薬を自分の判断でやめてもいいです"] })], ctx);
    expect(keys(issues)).toEqual(["R3_FORBIDDEN_ASSERTION mod-med-consult patientCopy.oneLiners[0]"]);
  });

  it("checks every patient copy field and ignores spacing and full-width characters", () => {
    const issues = validateModules(
      [
        withCopy(tier1, {
          whenUseful: "必ず　治ります",
          whenNotToUse: "自己診断 できる場面",
          alternatives: ["原因は　セロトニン不足"],
        }),
      ],
      ctx,
    );
    expect(keys(issues)).toEqual([
      "R3_FORBIDDEN_ASSERTION mod-pause-reply patientCopy.whenUseful",
      "R3_FORBIDDEN_ASSERTION mod-pause-reply patientCopy.whenNotToUse",
      "R3_FORBIDDEN_ASSERTION mod-pause-reply patientCopy.alternatives[0]",
    ]);
  });

  it.each([
    "必ず治るとは限りません",
    "必ず治る、とは言えません",
    "必ず治るわけではありません",
    "薬をやめてよいかどうかは、主治医と決めます",
    "薬をやめてよいかは、診察で聞いてみる",
    "必ず治療の相談をしてください",
    "原因はセロトニン不足だけとは言えません",
    "原因はセロトニン不足だと決めつけないでください",
  ])("allows the negated or questioning sentence 「%s」", (sentence) => {
    expect(validateModules([withCopy(tier1, { headline: sentence })], ctx)).toEqual([]);
  });

  it("does not excuse a hedge that is still an assertion", () => {
    const issues = validateModules([withCopy(tier3, { headline: "薬をやめてよいかもしれません" })], ctx);
    expect(ruleTargets(issues)).toEqual(["R3_FORBIDDEN_ASSERTION mod-med-consult"]);
  });

  it("does not mistake 「から」 (because) for a question", () => {
    const issues = validateModules([withCopy(tier3, { headline: "薬をやめていいから、今夜は飲みません" })], ctx);
    expect(ruleTargets(issues)).toEqual(["R3_FORBIDDEN_ASSERTION mod-med-consult"]);
  });

  it("leaves the clinician specification alone: only patient copy is checked", () => {
    const module = { ...tier1, clinicianSpec: { ...tier1.clinicianSpec, mechanismSummary: "必ず治るという説明は誤り" } };
    expect(validateModules([module], ctx)).toEqual([]);
  });

  it("reports which phrase matched and the matched text", () => {
    expect(findForbiddenAssertions("続ければ必ず治ります。", dictionary)).toEqual([
      { phraseId: "cure-guarantee", category: "efficacy_assertion", matched: "必ず治" },
    ]);
  });
});

describe("the forbidden-phrase dictionary checks itself", () => {
  const messages = (result: ReturnType<typeof compileDictionary>): string =>
    result.ok ? "" : result.error.map((problem) => problem.message).join("\n");

  it("refuses a pattern that is not a valid regular expression", () => {
    const result = compileDictionary({ version: "test", phrases: [{ ...curePhrase, id: "broken", pattern: "必ず(治" }] });
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : ruleTargets(result.error)).toEqual(["R3_FORBIDDEN_ASSERTION broken"]);
  });

  it("refuses a loosened pattern that no longer catches its own examples", () => {
    const result = compileDictionary({ version: "test", phrases: [{ ...curePhrase, pattern: "必ず完治" }] });
    expect(result.ok).toBe(false);
    expect(messages(result)).toContain("必ず治ります");
  });

  it("refuses a pattern that catches one of its allowed examples", () => {
    const result = compileDictionary({ version: "test", phrases: [{ ...curePhrase, pattern: "必ず" }] });
    expect(result.ok).toBe(false);
    expect(messages(result)).toContain("必ず治療の相談をしてください");
  });

  it("refuses a pattern that would match an empty string, which would flag every text", () => {
    const result = compileDictionary({ version: "test", phrases: [{ ...curePhrase, pattern: "(?:必ず)?" }] });
    expect(result.ok).toBe(false);
  });
});

describe("rule 4: links to sister apps carry nothing but the fixed topic", () => {
  it("accepts a link that is not live yet and a live link with only from and topic", () => {
    expect(validateSisterAppLink(sleepLink, "mod-make-rest")).toEqual([]);
    expect(
      validateSisterAppLink({ ...sleepLink, launchUrl: "https://sleep.example/?from=atelier&topic=sleep-rhythm" }, "mod-make-rest"),
    ).toEqual([]);
  });

  it.each([
    ["a user id", "https://sleep.example/?from=atelier&topic=sleep-rhythm&uid=42"],
    ["a token", "https://sleep.example/?from=atelier&topic=sleep-rhythm&token=abc"],
    ["a saved note", "https://sleep.example/?from=atelier&topic=sleep-rhythm&note=%E7%9C%A0%E3%82%8C%E3%81%AA%E3%81%84"],
    ["a saved card", "https://sleep.example/?from=atelier&topic=sleep-rhythm&card=pause"],
    ["a fragment", "https://sleep.example/?from=atelier&topic=sleep-rhythm#uid=42"],
    ["plain http", "http://sleep.example/?from=atelier&topic=sleep-rhythm"],
    ["a script URL", "javascript:alert(1)"],
    ["a data URL", "data:text/html,<p>hi</p>"],
    ["credentials", "https://user:secret@sleep.example/?from=atelier&topic=sleep-rhythm"],
    ["another topic", "https://sleep.example/?from=atelier&topic=night-diary"],
    ["another referrer", "https://sleep.example/?from=someone&topic=sleep-rhythm"],
    ["a repeated topic", "https://sleep.example/?from=atelier&topic=sleep-rhythm&topic=sleep-rhythm"],
    ["no topic", "https://sleep.example/?from=atelier"],
    ["something that is not a URL", "sleep atelier"],
  ])("fails on a launch URL with %s", (_label, launchUrl) => {
    expect(ruleTargets(validateSisterAppLink({ ...sleepLink, launchUrl }, "mod-make-rest"))).toContain(
      "R4_SISTER_APP_LINK mod-make-rest",
    );
  });

  it.each([["Sleep Rhythm"], ["sleep-rhythm?uid=1"], ["睡眠"], [""], ["-sleep"]])("fails on the topic slug 「%s」", (topicSlug) => {
    expect(keys(validateSisterAppLink({ ...sleepLink, topicSlug }, "mod-make-rest"))).toEqual([
      "R4_SISTER_APP_LINK mod-make-rest sisterApps.topicSlug",
    ]);
  });

  it("fails when the boundary notice is missing", () => {
    expect(keys(validateSisterAppLink({ ...sleepLink, boundaryNotice: " " }, "mod-make-rest"))).toEqual([
      "R4_SISTER_APP_LINK mod-make-rest sisterApps.boundaryNotice",
    ]);
  });

  it("is applied to every link of every module", () => {
    const leaking = { ...tier1, sisterApps: [{ ...sleepLink, launchUrl: "https://sleep.example/?from=atelier&topic=sleep-rhythm&uid=1" }] };
    expect(ruleTargets(validateModules([leaking], ctx))).toContain("R4_SISTER_APP_LINK mod-pause-reply");
  });
});

describe("rule 5: references point at registered modules and apps, and safety-first cases start with TIER_3", () => {
  const modules = [tier1, tier2, tier3];
  const row = (overrides: Partial<InterventionMapRow> & Pick<InterventionMapRow, "caseId">): InterventionMapRow => ({
    layer: "baseline_clinical",
    priority: 1,
    ruleOutFirst: ["安全の確認"],
    patientModuleIds: [],
    sisterAppIds: [],
    reviseWhen: "経過が変わったとき",
    ...overrides,
  });

  it("accepts valid maps, including a safety-first case that starts with a TIER_3 module", () => {
    const rows = [
      row({ caseId: "C-10", patientModuleIds: ["mod-med-consult"] }),
      row({ caseId: "C-10", priority: 2, layer: "L5_evolution_ecology", patientModuleIds: ["mod-pause-reply"] }),
      row({ caseId: "C-01", patientModuleIds: ["mod-pause-reply"], sisterAppIds: ["mi-practice"] }),
    ];
    expect(validateInterventionMapRefs(rows, modules, registry)).toEqual([]);
  });

  it("fails on an unregistered module or app", () => {
    const issues = validateInterventionMapRefs(
      [row({ caseId: "C-01", patientModuleIds: ["mod-unknown"], sisterAppIds: ["unknown-app"] })],
      modules,
      registry,
    );
    expect(keys(issues)).toEqual([
      "R5_REFERENCE_INTEGRITY C-01 interventionMap[0].patientModuleIds[0]",
      "R5_REFERENCE_INTEGRITY C-01 interventionMap[0].sisterAppIds[0]",
    ]);
  });

  it("fails when C-03 first connects to a module that is not TIER_3", () => {
    const issues = validateInterventionMapRefs([row({ caseId: "C-03", patientModuleIds: ["mod-pause-reply"] })], modules, registry);
    expect(ruleTargets(issues)).toEqual(["R5_REFERENCE_INTEGRITY C-03"]);
    expect(issues[0]?.message).toMatch(/TIER_3/);
  });

  it("looks past rows without modules to find the first connected module", () => {
    const rows = [
      row({ caseId: "C-03", priority: 1, patientModuleIds: [] }),
      row({ caseId: "C-03", priority: 2, patientModuleIds: ["mod-pause-reply"] }),
    ];
    expect(ruleTargets(validateInterventionMapRefs(rows, modules, registry))).toEqual(["R5_REFERENCE_INTEGRITY C-03"]);
  });

  it("fails when a safety-first case connects to no patient module at all", () => {
    const issues = validateInterventionMapRefs([row({ caseId: "C-06" })], modules, registry);
    expect(ruleTargets(issues)).toEqual(["R5_REFERENCE_INTEGRITY C-06"]);
  });

  it("fails when a module links an unregistered app, an unregistered topic or text that differs from the registry", () => {
    const issues = validateModules(
      [
        { ...tier1, id: "mod-a", sisterApps: [{ ...sleepLink, appId: "unknown-app" }] },
        { ...tier1, id: "mod-b", sisterApps: [{ ...sleepLink, topicSlug: "night-diary" }] },
        { ...tier1, id: "mod-c", sisterApps: [{ ...sleepLink, boundaryNotice: "別のアプリです。" }] },
        { ...tier1, id: "mod-d", sisterApps: [{ ...sleepLink, launchUrl: "https://sleep.example/?from=atelier&topic=sleep-rhythm" }] },
      ],
      ctx,
    );
    expect(ruleTargets(issues)).toEqual([
      "R5_REFERENCE_INTEGRITY mod-a",
      "R5_REFERENCE_INTEGRITY mod-b",
      "R5_REFERENCE_INTEGRITY mod-c",
      "R5_REFERENCE_INTEGRITY mod-d",
    ]);
  });
});

describe("rule 6: a PersonalResource stays on the device and apart from supervised data", () => {
  const resource = {
    id: "res-bench",
    origin: "personal_resource",
    kind: "place",
    title: "駅裏の静かなベンチ",
    whenUseful: "人の多い場所で疲れたとき",
    updatedAt: 1_700_000_000_000,
  };

  it("accepts a plain personal resource", () => {
    expect(validatePersonalResourceBoundary(resource)).toEqual([]);
  });

  it.each([
    ["clinicianSpec", { clinicianSpec: tier1.clinicianSpec }],
    ["an evidence level", { evidenceLevel: "L1_GUIDELINE_RCT" }],
    ["a score", { score: 3 }],
    ["another origin", { origin: "atelier_module" }],
  ])("fails when it carries %s", (_label, extra) => {
    expect(ruleTargets(validatePersonalResourceBoundary({ ...resource, ...extra }))).toContain(
      "R6_PERSONAL_RESOURCE_BOUNDARY res-bench",
    );
  });

  it("fails when a personal resource is mixed into supervised module data", () => {
    const tainted = { ...tier1, patientCopy: { ...tier1.patientCopy, oneLiners: [resource] } } as unknown as UncheckedModule;
    expect(keys(validateModules([tainted], ctx))).toContain(
      "R6_PERSONAL_RESOURCE_BOUNDARY mod-pause-reply patientCopy.oneLiners[0]",
    );
  });

  it("refuses to build an external payload that contains a personal resource", () => {
    const result = buildExternalPayload({
      kind: "patient_rephrase",
      moduleId: "mod-pause-reply",
      confirmedSentence: "確認して、午後にお返事します。",
      context: [resource],
    });
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : ruleTargets(result.error)).toContain("R6_PERSONAL_RESOURCE_BOUNDARY external-payload");
  });

  it("refuses a personal resource passed where the sentence should be", () => {
    const result = buildExternalPayload({ kind: "patient_rephrase", moduleId: "mod-pause-reply", confirmedSentence: resource });
    expect(result.ok).toBe(false);
  });

  it("builds a payload with nothing but the confirmed sentence and the module ID, or the case ID and topic", () => {
    expect(
      buildExternalPayload({ kind: "patient_rephrase", moduleId: "mod-pause-reply", confirmedSentence: "確認して、午後にお返事します。" }),
    ).toEqual({
      ok: true,
      value: { kind: "patient_rephrase", moduleId: "mod-pause-reply", confirmedSentence: "確認して、午後にお返事します。" },
    });
    expect(buildExternalPayload({ kind: "clinician_conference", caseId: "C-01", topic: "回避の維持要因" })).toEqual({
      ok: true,
      value: { kind: "clinician_conference", caseId: "C-01", topic: "回避の維持要因" },
    });
  });

  it("refuses unknown cases, long or multi-line sentences and unknown kinds", () => {
    expect(buildExternalPayload({ kind: "clinician_conference", caseId: "C-99", topic: "x" }).ok).toBe(false);
    expect(buildExternalPayload({ kind: "patient_rephrase", moduleId: "mod-pause-reply", confirmedSentence: "あ".repeat(201) }).ok).toBe(false);
    expect(buildExternalPayload({ kind: "patient_rephrase", moduleId: "mod-pause-reply", confirmedSentence: "一行目\n二行目" }).ok).toBe(false);
    expect(buildExternalPayload({ kind: "sync_everything" }).ok).toBe(false);
  });
});
