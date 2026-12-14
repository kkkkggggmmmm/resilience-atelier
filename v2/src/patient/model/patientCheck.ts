/**
 * 当事者版データ一式の自動検証（validate:patient — ルール P1〜P6）。
 * spec/SPEC-patient-skill-studio.md 第 7.4〜7.6 節・第 8 節。
 * - P1: TIER_3 モジュールへのメディア・ゲーム・ミックス・言い換え混入の完全禁止
 * - P2: 全 15 モジュールのプロファイル網羅と無音・静止画・字幕・テキスト代替の必須チェック
 * - P3: 禁止断定表現辞書（forbidden-phrases.json）＋罪悪感・ストリーク・ランキング語句の自動検出
 * - P4: 危機語検知（detectCrisisSignals）の自己検査（mustTrigger / mustNotTrigger）
 * - P5: PersonalResource 外部非送信境界 ＆ starterPocketLines の TIER_3 除外
 * - P6: 医学レビュー・読者観察状態（NOT_RUN 等）の集計（技術 PASS と混同しない）。
 *   医学レビューが済んでいないあいだは、当事者向けの文に「監修済み」などの済んだかのような言葉を書かせない
 */
import { buildExternalPayload } from "../../shared/externalPayload.ts";
import { findForbiddenAssertions, type CompiledDictionary } from "../../shared/forbiddenPhrases.ts";
import { isBlank } from "../../shared/guards.ts";
import type { UncheckedModule } from "../../shared/validators.ts";
import { CRISIS_SELF_TEST_CASES, detectCrisisSignals } from "../ai/crisisGuard.ts";
import {
  COPY_TONES,
  MEDIA_SLOTS,
  type PatientMediaCatalog,
  type PatientMixAndRephraseSeed,
  type PatientToneDictionary,
  type UncheckedMediaProfile,
} from "./types.ts";

export type PatientRuleId =
  | "P1_TIER3_MEDIA_ISOLATION"
  | "P2_MEDIA_FALLBACK_COMPLETENESS"
  | "P3_FORBIDDEN_OR_GUILT_COPY"
  | "P4_CRISIS_DETECTION_SELF_TEST"
  | "P5_PRIVACY_AND_TIER3_STARTER"
  | "P6_REVIEW_HONESTY";

export interface PatientValidationIssue {
  readonly rule: PatientRuleId;
  readonly target: string;
  readonly path: string;
  readonly message: string;
}

export interface PatientValidationReport {
  readonly profileCount: number;
  readonly tier3IsolatedCount: number;
  readonly animationCount: number;
  readonly conditionCount: number;
  readonly notRunMedicalCount: number;
  readonly notRunReaderCount: number;
  readonly issues: readonly PatientValidationIssue[];
}

export interface PatientBundleInput {
  readonly modules: readonly UncheckedModule[];
  readonly dictionary: CompiledDictionary;
  readonly mediaCatalog: PatientMediaCatalog;
  readonly tones: PatientToneDictionary;
  readonly scenarios: PatientMixAndRephraseSeed;
}

/** 医学レビューが済んだかのように読める言葉（未実施のあいだは当事者向けの文に書かない・P6）。 */
const REVIEW_CLAIM_PATTERN = /(?:監修済|監修ずみ|医師監修|医学監修|専門家監修|医学レビュー済|レビュー済み)/u;

/** メンタルヘルス領域で逆効果になるストリーク・ランキング・罪悪感誘導語句（仕様 §3・§5.3）。 */
const ANTI_GUILT_STREAK_PATTERN =
  /(?:連続日数|連続ログイン|ストリーク|ログインボーナス|ランキング|順位表|毎日必ず|サボ(?:り|っ)|できないのは意志が弱|減点|不合格)/u;

function collectStrings(value: unknown, prefix: string): readonly [string, string][] {
  if (typeof value === "string") {
    return [[prefix, value]];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown, index) => collectStrings(item, `${prefix}[${String(index)}]`));
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => collectStrings(child, prefix === "" ? key : `${prefix}.${key}`));
  }
  return [];
}

function checkTextSafety(
  target: string,
  entries: readonly [string, string][],
  dictionary: CompiledDictionary,
  issues: PatientValidationIssue[],
): void {
  for (const [path, text] of entries) {
    for (const hit of findForbiddenAssertions(text, dictionary)) {
      issues.push({
        rule: "P3_FORBIDDEN_OR_GUILT_COPY",
        target,
        path,
        message: `禁止断定表現「${hit.matched}」（${hit.phraseId}）が含まれています。`,
      });
    }
    const guiltMatch = ANTI_GUILT_STREAK_PATTERN.exec(text.normalize("NFKC"));
    if (guiltMatch !== null) {
      issues.push({
        rule: "P3_FORBIDDEN_OR_GUILT_COPY",
        target,
        path,
        message: `ストリーク・ランキング・罪悪感誘導にあたる表現「${guiltMatch[0]}」が含まれています。`,
      });
    }
  }
}

export function checkPatientBundle(input: PatientBundleInput): PatientValidationReport {
  const issues: PatientValidationIssue[] = [];
  const moduleById = new Map(input.modules.map((mod) => [mod.id, mod]));
  const animationById = new Map(input.mediaCatalog.animations.map((anim) => [anim.id, anim]));
  const seenProfileIds = new Set<string>();
  let tier3IsolatedCount = 0;
  let notRunMedicalCount = 0;
  let notRunReaderCount = 0;

  // P1 & P2: Profiles vs SharedModules
  for (const rawProfile of input.mediaCatalog.profiles as readonly UncheckedMediaProfile[]) {
    const mod = moduleById.get(rawProfile.moduleId);
    if (seenProfileIds.has(rawProfile.moduleId)) {
      issues.push({
        rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
        target: rawProfile.moduleId,
        path: "profiles",
        message: "同じ moduleId のメディアプロファイルが重複しています。",
      });
    }
    seenProfileIds.add(rawProfile.moduleId);

    if (mod === undefined) {
      issues.push({
        rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
        target: rawProfile.moduleId,
        path: "moduleId",
        message: "未登録の moduleId を参照しています。",
      });
      continue;
    }

    if (rawProfile.riskTier !== mod.riskTier) {
      issues.push({
        rule: "P1_TIER3_MEDIA_ISOLATION",
        target: rawProfile.moduleId,
        path: "riskTier",
        message: `プロファイルの riskTier（${rawProfile.riskTier}）が SharedModule（${mod.riskTier}）と一致しません。`,
      });
    }

    if (isBlank(rawProfile.fallbackTextSummary)) {
      issues.push({
        rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
        target: rawProfile.moduleId,
        path: "fallbackTextSummary",
        message: "無音・静止・低速回線でのテキスト代替（fallbackTextSummary）が必要です。",
      });
    }

    if (rawProfile.reviewStatus.medicalReview === "NOT_RUN") {
      notRunMedicalCount += 1;
    }
    if (rawProfile.reviewStatus.readerCheck === "NOT_RUN") {
      notRunReaderCount += 1;
    }

    if (mod.riskTier === "TIER_3_CONSULT_SAFETY_ONLY") {
      if (rawProfile.matchedSlots.length > 0 || rawProfile.animationId !== undefined || rawProfile.curatedScene !== undefined || rawProfile.soundCue !== undefined) {
        issues.push({
          rule: "P1_TIER3_MEDIA_ISOLATION",
          target: rawProfile.moduleId,
          path: "matchedSlots",
          message: "TIER_3 モジュールは matchedSlots を空配列にし、動画・音楽・アニメ・AI リハーサルを一切紐づけてはいけません。",
        });
      } else {
        tier3IsolatedCount += 1;
      }
      if (rawProfile.moduleId in input.scenarios.moduleOverrides || rawProfile.moduleId in input.scenarios.fixedRephraseByModule) {
        issues.push({
          rule: "P1_TIER3_MEDIA_ISOLATION",
          target: rawProfile.moduleId,
          path: "scenarios",
          message: "TIER_3 モジュールに条件ミックスや言い換え候補を紐づけてはいけません。",
        });
      }
      continue;
    }

    // TIER_1 / TIER_2 slot completeness
    for (const slot of rawProfile.matchedSlots) {
      if (!MEDIA_SLOTS.includes(slot)) {
        issues.push({
          rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
          target: rawProfile.moduleId,
          path: "matchedSlots",
          message: `未定義のメディアスロット「${slot}」が含まれています。`,
        });
      }
    }

    if (rawProfile.matchedSlots.includes("mechanism_anim")) {
      const anim = rawProfile.animationId === undefined ? undefined : animationById.get(rawProfile.animationId as never);
      if (anim === undefined || anim.steps.length < 3) {
        issues.push({
          rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
          target: rawProfile.moduleId,
          path: "animationId",
          message: "mechanism_anim スロットには、静止ステップ（3 段階以上）を持つ登録済み図解が必要です。",
        });
      }
    }

    if (rawProfile.matchedSlots.includes("curated_video")) {
      const scene = rawProfile.curatedScene;
      if (
        scene === undefined ||
        isBlank(scene.pausePrompt) ||
        scene.captions.length < 2 ||
        scene.scriptLines.length < 2 ||
        scene.stillFrames.length < 3
      ) {
        issues.push({
          rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
          target: rawProfile.moduleId,
          path: "curatedScene",
          message: "curated_video スロットには一時停止問いかけ・同期字幕・台本・3 コマ以上の静止画代替が必須です。",
        });
      }
    }

    if (rawProfile.matchedSlots.includes("generated_music")) {
      const cue = rawProfile.soundCue;
      if (
        cue === undefined ||
        isBlank(cue.silentTextFallback) ||
        isBlank(cue.externalAttentionAlternative) ||
        cue.pacingSteps.length < 2
      ) {
        issues.push({
          rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
          target: rawProfile.moduleId,
          path: "soundCue",
          message: "generated_music スロットには無音テキスト代替（silentTextFallback）と外へ注意を向ける案（externalAttentionAlternative）が必須です。",
        });
      }
    }

    if (rawProfile.matchedSlots.includes("llm_rephrase")) {
      const fixed = input.scenarios.fixedRephraseByModule[rawProfile.moduleId];
      if (fixed === undefined || fixed.length < 2) {
        issues.push({
          rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
          target: rawProfile.moduleId,
          path: "fixedRephraseByModule",
          message: "llm_rephrase スロットにはオフライン／障害用の固定候補（あらかじめ用意した言い換えの例）が 2 件以上必要です。",
        });
      }
    }
  }

  for (const mod of input.modules) {
    if (!seenProfileIds.has(mod.id)) {
      issues.push({
        rule: "P2_MEDIA_FALLBACK_COMPLETENESS",
        target: mod.id,
        path: "profiles",
        message: `SharedModule「${mod.id}」に対応する ModuleMediaProfile がありません。`,
      });
    }
  }

  // P3: Copy & guilt/streak inspection across tones, media, and scenarios
  const toneMap: Record<string, unknown> = input.tones.tones;
  for (const toneKey of COPY_TONES) {
    if (toneMap[toneKey] === undefined) {
      issues.push({
        rule: "P3_FORBIDDEN_OR_GUILT_COPY",
        target: "tones.json",
        path: `tones.${toneKey}`,
        message: `トーン「${toneKey}」が定義されていません。`,
      });
    }
  }
  checkTextSafety("tones.json", collectStrings(input.tones, ""), input.dictionary, issues);
  checkTextSafety("profiles.json", collectStrings(input.mediaCatalog, ""), input.dictionary, issues);
  checkTextSafety("scenarios.json", collectStrings(input.scenarios, ""), input.dictionary, issues);

  // P4: Crisis detector self-test
  for (const trigger of CRISIS_SELF_TEST_CASES.mustTrigger) {
    if (!detectCrisisSignals(trigger).triggered) {
      issues.push({
        rule: "P4_CRISIS_DETECTION_SELF_TEST",
        target: "crisisGuard",
        path: "mustTrigger",
        message: `危機語サンプル「${trigger}」を検知できませんでした。`,
      });
    }
  }
  for (const safe of CRISIS_SELF_TEST_CASES.mustNotTrigger) {
    if (detectCrisisSignals(safe).triggered) {
      issues.push({
        rule: "P4_CRISIS_DETECTION_SELF_TEST",
        target: "crisisGuard",
        path: "mustNotTrigger",
        message: `通常の生活文「${safe}」が危機語として誤検知されました。`,
      });
    }
  }

  // P6: Review honesty — 医学レビュー未実施のあいだは、当事者向けの文に「監修済み」などを書かない
  const anyMedicalReviewPending =
    notRunMedicalCount > 0 || input.modules.some((module) => module.reviewStatus.medicalReview !== "APPROVED");
  if (anyMedicalReviewPending) {
    const patientFacing: readonly (readonly [string, readonly [string, string][]])[] = [
      ["tones.json", collectStrings(input.tones, "")],
      ["profiles.json", collectStrings(input.mediaCatalog, "")],
      ["scenarios.json", collectStrings(input.scenarios, "")],
      ...input.modules.map((module): readonly [string, readonly [string, string][]] => [
        `modules.json:${module.id}`,
        collectStrings(module.patientCopy, "patientCopy"),
      ]),
    ];
    for (const [target, entries] of patientFacing) {
      for (const [path, text] of entries) {
        const claim = REVIEW_CLAIM_PATTERN.exec(text.normalize("NFKC"));
        if (claim !== null) {
          issues.push({
            rule: "P6_REVIEW_HONESTY",
            target,
            path,
            message: `医学レビューが済んでいないのに「${claim[0]}」と書かれています。「医学レビュー前」など、いまの状態に合わせてください。`,
          });
        }
      }
    }
  }

  // P5: Privacy external payload guard & starterPocketLines TIER_3 check
  const probeBlocked = buildExternalPayload({
    kind: "patient_rephrase",
    moduleId: "mod-pause-reply",
    confirmedSentence: "確認して午後にお返事します。",
    personalResource: { origin: "personal_resource", title: "好きな曲" },
  });
  if (probeBlocked.ok) {
    issues.push({
      rule: "P5_PRIVACY_AND_TIER3_STARTER",
      target: "externalPayload",
      path: "personalResource",
      message: "PersonalResource を含む外部送信ペイロードが遮断されませんでした。",
    });
  }
  for (const starter of input.scenarios.starterPocketLines) {
    const mod = moduleById.get(starter.sourceModuleId);
    if (mod === undefined || mod.riskTier === "TIER_3_CONSULT_SAFETY_ONLY") {
      issues.push({
        rule: "P5_PRIVACY_AND_TIER3_STARTER",
        target: starter.id,
        path: "starterPocketLines",
        message: `初期ポケット文「${starter.id}」が未登録または TIER_3 モジュールを参照しています。`,
      });
    }
  }

  return {
    profileCount: input.mediaCatalog.profiles.length,
    tier3IsolatedCount,
    animationCount: input.mediaCatalog.animations.length,
    conditionCount: input.scenarios.conditions.length,
    notRunMedicalCount,
    notRunReaderCount,
    issues,
  };
}
