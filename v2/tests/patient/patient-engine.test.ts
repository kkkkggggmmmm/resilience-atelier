// Task 24 (TDD): Crisis guard, controlled rephrase fallback, TIER_3 isolation,
// condition mix (non-scored, TIER_1/TIER_2 only), welcome-back & progressive recommendations,
// and patientCheck validator rules P1-P6.
import { describe, expect, it, vi } from "vitest";
import {
  CRISIS_SELF_TEST_CASES,
  detectCrisisSignals,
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

describe("crisisGuard & controlled rephrase", () => {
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
});
