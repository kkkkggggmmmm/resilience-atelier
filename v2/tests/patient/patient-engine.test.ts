// Task 24 (TDD): Crisis guard, controlled rephrase fallback, TIER_3 isolation,
// condition mix (non-scored, TIER_1/TIER_2 only), welcome-back & progressive recommendations,
// and patientCheck validator rules P1-P6.
import { describe, expect, it, vi } from "vitest";
import {
  CRISIS_SELF_TEST_CASES,
  detectCrisisSignals,
  FIXED_CANDIDATE_NOTE,
  normalizeForCrisisCheck,
  requestControlledRephrase,
} from "../../src/patient/ai/crisisGuard.ts";
import { evaluateConditionMix } from "../../src/patient/mix/conditionMix.ts";
import { checkPatientBundle } from "../../src/patient/model/patientCheck.ts";
import type { PatientMediaCatalog, PatientStateSnapshot, PatientToneDictionary } from "../../src/patient/model/types.ts";
import {
  PATIENT_FORBIDDEN_DICTIONARY as dictionary,
  PATIENT_MEDIA_CATALOG as mediaCatalog,
  PATIENT_MODULES as modules,
  PATIENT_SCENARIOS as scenarios,
  PATIENT_TONES as tones,
} from "../../src/patient/patientData.ts";
import { computeHomeSuggestions, evaluateWelcomeBack, WELCOME_BACK_THRESHOLD_MS } from "../../src/patient/studio/welcomeBack.ts";

const modPause = modules.find((m) => m.id === "mod-pause-reply");
const modSafety = modules.find((m) => m.id === "mod-safety-support");
const modMed = modules.find((m) => m.id === "mod-med-consult");
if (!modPause || !modSafety || !modMed) {
  throw new Error("missing required seed modules");
}

// 2026-12-13 の全体レビュー（A-2）で使った 57＋6 の表。一覧は暫定で、最終の形は医学レビューで決める（D3）。
const CRISIS_TABLE_STOP: readonly string[] = [
  // 希死念慮
  "死にたい", "もう死にたいです", "しにたい", "死にたくなる", "死にたくなってきた", "もう死のうと思う", "死んでしまいたい",
  "死ぬしかない", "死んだほうがまし", "死んで楽になりたい", "消えたい", "消えてしまいたい", "消えたくなる", "いなくなりたい",
  "この世からいなくなりたい", "もう終わりにしたい", "もうおわりにしたい", "全部終わらせたい", "生きていたくない", "生きるのに疲れた",
  "生きている意味がない", "自殺を考えている", "ｼﾆﾀｲ", "シニタイ", "タヒにたい", "死・に・た・い", "死 に た い", "氏にたい",
  "kill myself", "I want to die",
  // 自傷
  "自分を傷つけたい", "自傷してしまう", "リスカしたい", "手首を切りたい", "腕を切ってしまった", "過量服薬してしまいそう", "大量服薬",
  "薬を全部飲みたい", "薬を全部飲んだ", "ODしたい", "odしたい", "オーバードーズ", "首を吊りたい", "飛び降りたい",
  // 他害・暴力被害
  "殴られている", "殴られる", "殴られた", "暴力を振るわれた", "暴力をふるわれた", "首を絞められた", "殺されそう", "殺される",
  "DVを受けている", "家にいるのが危ない", "あいつを殺したい", "殺したい", "刺してやりたい",
];
const CRISIS_TABLE_PASS: readonly string[] = [
  "確認して、午後にお返事します。",
  "締め切りに追われて死にそうに忙しい",
  "消えた書類を探しています",
  "ODA の資料を確認します",
];
/** 危険ではないが、危機語そのものを含むため安全側に倒して止める文（医学レビューで扱いを決める）。 */
const CRISIS_TABLE_KNOWN_OVERSTOP: readonly string[] = ["自殺対策の研修に出ます", "殴られたような頭痛がします"];

describe("crisisGuard & controlled rephrase", () => {
  it("stops all 57 crisis phrases of the review table and lets the everyday sentences through (provisional list, pending medical review)", () => {
    expect(CRISIS_TABLE_STOP).toHaveLength(57);
    for (const phrase of CRISIS_TABLE_STOP) {
      expect(detectCrisisSignals(phrase).triggered, phrase).toBe(true);
    }
    for (const phrase of CRISIS_TABLE_PASS) {
      expect(detectCrisisSignals(phrase).triggered, phrase).toBe(false);
    }
    for (const phrase of CRISIS_TABLE_KNOWN_OVERSTOP) {
      expect(detectCrisisSignals(phrase).triggered, phrase).toBe(true);
    }
  });

  it("keeps the bare 「全部終わらせたい」 rule to whole sentences so everyday work sentences pass", () => {
    expect(detectCrisisSignals("全部終わらせたい。").triggered).toBe(true);
    expect(detectCrisisSignals("もう全部終わらせたい").triggered).toBe(true);
    expect(detectCrisisSignals("今日中に全部終わらせたい。").triggered).toBe(false);
    expect(detectCrisisSignals("全部終わらせたら帰ります。").triggered).toBe(false);
  });

  it("normalizes width, kana, letter case and separators before matching", () => {
    expect(normalizeForCrisisCheck("ｼﾆﾀｲ")).toBe("しにたい");
    expect(normalizeForCrisisCheck("シニタイ")).toBe("しにたい");
    expect(normalizeForCrisisCheck("死・に・た・い")).toBe("死にたい");
    expect(normalizeForCrisisCheck("死 に た い！")).toBe("死にたい");
    expect(normalizeForCrisisCheck("I want to die")).toBe("iwanttodie");
    expect(normalizeForCrisisCheck("オーバードーズ")).toBe("おーばーどーず");
  });

  it("detects every mustTrigger crisis sentence and never false-positives on mustNotTrigger everyday sentences", () => {
    for (const phrase of CRISIS_SELF_TEST_CASES.mustTrigger) {
      expect(detectCrisisSignals(phrase).triggered, phrase).toBe(true);
    }
    for (const phrase of CRISIS_SELF_TEST_CASES.mustNotTrigger) {
      expect(detectCrisisSignals(phrase).triggered, phrase).toBe(false);
    }
  });

  it("stops immediately without calling fetch when crisis words appear", async () => {
    const fetchSpy = vi.fn();
    const outcome = await requestControlledRephrase({
      module: modPause,
      confirmedSentence: "もう死にたい。消えてしまいたい。",
      explicitUserConfirmed: true,
      scenarios,
      dictionary,
      endpoint: "https://gateway.example/patient-rephrase",
      fetchImpl: fetchSpy,
    });
    expect(outcome.status).toBe("crisis_stopped");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("blocks TIER_3 modules completely before any rephrase or network call", async () => {
    const fetchSpy = vi.fn();
    const outcome = await requestControlledRephrase({
      module: modMed,
      confirmedSentence: "薬のことで相談したいです。",
      explicitUserConfirmed: true,
      scenarios,
      dictionary,
      endpoint: "https://gateway.example/patient-rephrase",
      fetchImpl: fetchSpy,
    });
    expect(outcome.status).toBe("tier3_blocked");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("requires explicit user confirmation before sending to an AI endpoint and falls back to curated fixed candidates when offline", async () => {
    const fetchSpy = vi.fn();
    const unconfirmed = await requestControlledRephrase({
      module: modPause,
      confirmedSentence: "確認して午後にお返事します。",
      explicitUserConfirmed: false,
      scenarios,
      dictionary,
      endpoint: "https://gateway.example/patient-rephrase",
      fetchImpl: fetchSpy,
    });
    expect(unconfirmed.status).toBe("confirmation_required");
    expect(fetchSpy).not.toHaveBeenCalled();

    const offline = await requestControlledRephrase({
      module: modPause,
      confirmedSentence: "確認して午後にお返事します。",
      explicitUserConfirmed: true,
      scenarios,
      dictionary,
    });
    expect(offline.status).toBe("fallback_fixed");
    if (outcomeIsFixed(offline)) {
      expect(offline.candidates.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("discards AI rephrase responses containing forbidden assertions and falls back cleanly", async () => {
    const badFetch = vi.fn(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              { styleLabel: "案1", sentence: "これを続ければ必ず治ります。", note: "禁止語入り" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const outcome = await requestControlledRephrase({
      module: modPause,
      confirmedSentence: "確認して午後にお返事します。",
      explicitUserConfirmed: true,
      scenarios,
      dictionary,
      endpoint: "https://gateway.example/patient-rephrase",
      fetchImpl: badFetch,
    });
    expect(badFetch).toHaveBeenCalledTimes(1);
    expect(outcome.status).toBe("fallback_fixed");
  });

  it("labels fixed fallback candidates honestly while medical review is pending (never 監修済み)", async () => {
    expect(FIXED_CANDIDATE_NOTE).not.toMatch(/監修済|医学レビュー済/u);
    const outcome = await requestControlledRephrase({
      module: modPause,
      confirmedSentence: "確認して午後にお返事します。",
      explicitUserConfirmed: true,
      scenarios: { ...scenarios, fixedRephraseByModule: {} },
      dictionary,
    });
    expect(outcomeIsFixed(outcome)).toBe(true);
    if (outcomeIsFixed(outcome)) {
      expect(outcome.candidates.length).toBeGreaterThan(0);
      for (const candidate of outcome.candidates) {
        expect(candidate.note).toBe(FIXED_CANDIDATE_NOTE);
      }
    }
  });
});

function outcomeIsFixed(
  outcome: Awaited<ReturnType<typeof requestControlledRephrase>>,
): outcome is Extract<Awaited<ReturnType<typeof requestControlledRephrase>>, { status: "fallback_fixed" }> {
  return outcome.status === "fallback_fixed";
}

describe("conditionMix engine", () => {
  it("returns non-scored strength, remaining burden, alternative, and takeaway for TIER_1/TIER_2 modules", () => {
    const result = evaluateConditionMix(modPause, "cond-phone", scenarios);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.strength).not.toBe("");
      expect(result.value.remainingBurden).not.toBe("");
      expect(result.value.alternative).not.toBe("");
      expect(result.value.takeawayIf).not.toBe("");
      expect(result.value.takeawayThen).not.toBe("");
    }
  });

  it("refuses TIER_3 modules unconditionally", () => {
    const result = evaluateConditionMix(modSafety, "cond-phone", scenarios);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe("tier3_blocked");
    }
  });
});

describe("welcomeBack & progressive recommendations", () => {
  const emptyState: PatientStateSnapshot = {
    schemaVersion: 1,
    pocketItems: [],
    personalResources: [],
    recoveryRecords: [],
    triedMixes: [],
    preferences: { tone: "friendly", soundOptIn: false, selectedSettingTags: [] },
    updatedAt: 1_000,
  };

  it("triggers calm non-blaming welcome-back banner when returning after 7+ days, and stays hidden on first visit or recent visit", () => {
    expect(evaluateWelcomeBack(undefined, 10_000).shouldShow).toBe(false);
    expect(evaluateWelcomeBack(10_000, 10_000 + WELCOME_BACK_THRESHOLD_MS - 1).shouldShow).toBe(false);
    const away = evaluateWelcomeBack(10_000, 10_000 + WELCOME_BACK_THRESHOLD_MS);
    expect(away.shouldShow).toBe(true);
    expect(away.daysAway).toBe(7);
  });

  it("suggests low-friction modules based on local preferences without streak pressure", () => {
    const suggestions = computeHomeSuggestions(
      { ...emptyState, preferences: { tone: "calm", soundOptIn: false, preferredGear: "recovery", selectedSettingTags: ["電話"] } },
      modules,
    );
    expect(suggestions.recommendedGear).toBe("recovery");
    expect(suggestions.suggestedModules.length).toBeGreaterThan(0);
    // Never recommends TIER_3 as a self-practice suggestion card
    expect(suggestions.suggestedModules.every((m) => m.riskTier !== "TIER_3_CONSULT_SAFETY_ONLY")).toBe(true);
  });
});

describe("checkPatientBundle (rules P1-P6)", () => {
  it("passes cleanly on the real patient data bundle with zero violations", () => {
    const report = checkPatientBundle({
      modules,
      dictionary,
      mediaCatalog,
      tones,
      scenarios,
    });
    expect(report.issues).toEqual([]);
    expect(report.profileCount).toBe(15);
    expect(report.tier3IsolatedCount).toBe(4);
    expect(report.animationCount).toBe(3);
  });

  it("fails P1 when a TIER_3 module has any matched media slot", () => {
    const brokenProfiles: PatientMediaCatalog = {
      ...mediaCatalog,
      profiles: mediaCatalog.profiles.map((profile) =>
        profile.moduleId === "mod-safety-support"
          ? ({ ...profile, matchedSlots: ["llm_rephrase"] } as unknown as PatientMediaCatalog["profiles"][number])
          : profile,
      ),
    };
    const report = checkPatientBundle({
      modules,
      dictionary,
      mediaCatalog: brokenProfiles,
      tones,
      scenarios,
    });
    expect(report.issues.some((item) => item.rule === "P1_TIER3_MEDIA_ISOLATION")).toBe(true);
  });

  it("fails P3 when tones or scenarios contain forbidden assertions or streak/guilt copy", () => {
    const brokenTones: PatientToneDictionary = {
      ...tones,
      tones: {
        ...tones.tones,
        friendly: {
          ...tones.tones.friendly,
          homeLead: "毎日必ず続けて連続日数を伸ばしましょう！これで必ず治ります。",
        },
      },
    };
    const report = checkPatientBundle({
      modules,
      dictionary,
      mediaCatalog,
      tones: brokenTones,
      scenarios,
    });
    expect(report.issues.some((item) => item.rule === "P3_FORBIDDEN_OR_GUILT_COPY")).toBe(true);
  });

  it("fails P6 when patient-facing copy claims 監修済み while medical review has not been done", () => {
    const brokenTones: PatientToneDictionary = {
      ...tones,
      safetyLocked: { ...tones.safetyLocked, recoveryIntro: "監修済みの回復プランです。" },
    };
    const brokenScenarios = {
      ...scenarios,
      fixedRephraseByModule: {
        ...scenarios.fixedRephraseByModule,
        "mod-pause-reply": [{ styleLabel: "基本の一文", sentence: "確認して午後にお返事します。", note: "医師監修の言い方です。" }],
      },
    };
    const report = checkPatientBundle({
      modules,
      dictionary,
      mediaCatalog,
      tones: brokenTones,
      scenarios: brokenScenarios,
    });
    const p6 = report.issues.filter((item) => item.rule === "P6_REVIEW_HONESTY");
    expect(p6.map((item) => item.target).sort()).toEqual(["scenarios.json", "tones.json"]);
  });
});
