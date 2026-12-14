/**
 * 当事者版「オーダーメイド・スキルアップ・スタジオ」のデータ契約（spec/SPEC-patient-skill-studio.md 第 2〜7 節）。
 * - 医療者版の症例・clinicianSpec・採点・ストリーク（連続日数）を一切持たない。
 * - TIER_3 モジュールは型の上でもメディアスロットを空配列に固定する。
 */
import type { PersonalResource, RiskTier } from "../../shared/ontology.ts";

export const PATIENT_SPACES = ["pocket", "studio", "shelf"] as const;
export type PatientSpace = (typeof PATIENT_SPACES)[number];

export const STUDIO_GEARS = ["practice", "tune", "recovery"] as const;
export type StudioGear = (typeof STUDIO_GEARS)[number];

export const COPY_TONES = ["calm", "smart", "friendly"] as const;
export type CopyTone = (typeof COPY_TONES)[number];

export const MEDIA_SLOTS = ["llm_rephrase", "mechanism_anim", "curated_video", "generated_music"] as const;
export type MediaSlot = (typeof MEDIA_SLOTS)[number];

export const PATIENT_ANIMATION_IDS = ["pat-anim-avoidance-loop", "pat-anim-energy-friction", "pat-anim-alarm-lens"] as const;
export type PatientAnimationId = (typeof PATIENT_ANIMATION_IDS)[number];

export const SOUND_CUE_KINDS = ["breathing_60s", "transition_3m", "anchor_chime"] as const;
export type SoundCueKind = (typeof SOUND_CUE_KINDS)[number];

/** ポケットの推奨ピン上限（超過しても登録でき、古いものや未ピンは棚に静かにしまわれる）。 */
export const RECOMMENDED_POCKET_PIN_LIMIT = 3;

export interface IfThenPocketItem {
  readonly id: string;
  readonly origin: "module_derived" | "own";
  readonly sourceModuleId?: string;
  readonly ifCondition: string;
  readonly thenAction: string;
  readonly settingTag?: string;
  readonly pinnedInPocket: boolean;
  readonly updatedAt: number;
}

export interface ClinicOneLiner {
  readonly text: string;
  readonly contextNote?: string;
  readonly updatedAt: number;
}

/** リカバリーギアでの「休む」記録。連続日数や未達成にはしない。 */
export interface RecoverySessionRecord {
  readonly id: string;
  readonly note: string;
  readonly completedAt: number;
}

/** 条件ミックス遊びで試した組み合わせの静かな蓄積（正誤・点数は持たない）。 */
export interface TriedMixRecord {
  readonly id: string;
  readonly moduleId: string;
  readonly conditionId: string;
  readonly notedAt: number;
}

export interface PatientPreferences {
  readonly tone: CopyTone;
  /** 音の再生を本人が許可したか。既定は必ず false（デフォルト無音）。 */
  readonly soundOptIn: boolean;
  readonly preferredGear?: StudioGear;
  readonly selectedSettingTags: readonly string[];
}

export interface PatientStateSnapshot {
  readonly schemaVersion: 1;
  readonly pocketItems: readonly IfThenPocketItem[];
  readonly personalResources: readonly PersonalResource[];
  readonly clinicLine?: ClinicOneLiner;
  readonly recoveryRecords: readonly RecoverySessionRecord[];
  readonly triedMixes: readonly TriedMixRecord[];
  readonly preferences: PatientPreferences;
  readonly lastVisitAt?: number;
  readonly updatedAt: number;
}

export interface PatientDiagramParam {
  readonly id: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
  readonly lowLabel: string;
  readonly highLabel: string;
}

export interface PatientMechanismDiagram {
  readonly id: PatientAnimationId;
  readonly title: string;
  readonly shortCopy: string;
  readonly durationSeconds: number;
  readonly params: readonly PatientDiagramParam[];
  readonly steps: readonly string[];
  readonly gentleNote: string;
  readonly reviewStatus: {
    readonly medicalReview: "NOT_RUN" | "IN_REVIEW" | "APPROVED";
    readonly readerCheck: "NOT_RUN" | "OBSERVED";
  };
}

export interface CuratedStillFrame {
  readonly label: string;
  readonly visual: string;
  readonly caption: string;
}

export interface CuratedScriptLine {
  readonly speaker: string;
  readonly line: string;
}

export interface CuratedSceneAsset {
  readonly sceneId: string;
  readonly title: string;
  readonly durationSeconds: number;
  /** 重要台詞の直前で一時停止し、自分の次の一手を考えてから進められる問いかけ。 */
  readonly pausePrompt: string;
  readonly captions: readonly string[];
  readonly scriptLines: readonly CuratedScriptLine[];
  readonly stillFrames: readonly CuratedStillFrame[];
  readonly assetStatus: "storyboard_draft_not_reviewed";
}

export interface SoundCueAsset {
  readonly cueId: string;
  readonly title: string;
  readonly kind: SoundCueKind;
  readonly durationSeconds: number;
  readonly pacingSteps: readonly string[];
  readonly silentTextFallback: string;
  readonly externalAttentionAlternative: string;
}

interface ModuleMediaProfileCommon {
  readonly moduleId: string;
  readonly fallbackTextSummary: string;
  readonly reviewStatus: {
    readonly medicalReview: "NOT_RUN" | "IN_REVIEW" | "APPROVED";
    readonly readerCheck: "NOT_RUN" | "OBSERVED";
  };
}

export interface SelfSkillMediaProfile extends ModuleMediaProfileCommon {
  readonly riskTier: "TIER_1_SELF_SKILL" | "TIER_2_CONDITIONAL_SKILL";
  readonly matchedSlots: readonly MediaSlot[];
  readonly animationId?: PatientAnimationId;
  readonly curatedScene?: CuratedSceneAsset;
  readonly soundCue?: SoundCueAsset;
}

export interface ConsultSafetyMediaProfile extends ModuleMediaProfileCommon {
  readonly riskTier: "TIER_3_CONSULT_SAFETY_ONLY";
  readonly matchedSlots: readonly [];
  readonly animationId?: undefined;
  readonly curatedScene?: undefined;
  readonly soundCue?: undefined;
}

export type ModuleMediaProfile = SelfSkillMediaProfile | ConsultSafetyMediaProfile;

export interface PatientMediaCatalog {
  readonly version: string;
  readonly animations: readonly PatientMechanismDiagram[];
  readonly profiles: readonly ModuleMediaProfile[];
}

export interface ToneVariantCopy {
  readonly label: string;
  readonly description: string;
  readonly homeLead: string;
  readonly pocketIntro: string;
  readonly studioIntro: string;
  readonly shelfIntro: string;
  readonly practiceGearHint: string;
  readonly tuneGearHint: string;
  readonly mixIntro: string;
}

/** TIER_3・リカバリー・危機停止・おかえり設計は常に静かな安全固定文体（A 基準）に固定する。 */
export interface SafetyLockedCopy {
  readonly tier3Notice: string;
  readonly tier3EmergencyHeading: string;
  /** 赤い枠の 1 行目。危ないときにすること（全 TIER_3 ページ共通・固定文） */
  readonly tier3EmergencyAction: string;
  readonly tier3ConsultHeading: string;
  readonly recoveryIntro: string;
  readonly recoveryCompleteMessage: string;
  readonly crisisStoppedHeading: string;
  readonly crisisStoppedBody: string;
  readonly welcomeBackHeading: string;
  readonly welcomeBackBody: string;
  readonly welcomeChoicePocket: string;
  readonly welcomeChoiceShort: string;
  readonly welcomeChoiceRest: string;
  /** おかえり画面の「今日は休む」を押したとき、その 1 回で休んだ記録を付けたことを伝える（B-12） */
  readonly welcomeRestRecorded: string;
}

export interface PatientToneDictionary {
  readonly version: string;
  readonly defaultMixNote: string;
  readonly tones: Readonly<Record<CopyTone, ToneVariantCopy>>;
  readonly safetyLocked: SafetyLockedCopy;
}

export interface ConditionCard {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
}

export interface MixResultGuidance {
  readonly strength: string;
  readonly remainingBurden: string;
  readonly alternative: string;
  readonly takeawayIf: string;
  readonly takeawayThen: string;
}

export interface FixedRephraseCandidate {
  readonly styleLabel: string;
  readonly sentence: string;
  readonly note: string;
}

export interface PatientMixAndRephraseSeed {
  readonly version: string;
  readonly conditions: readonly ConditionCard[];
  readonly moduleOverrides: Readonly<Record<string, Readonly<Record<string, MixResultGuidance>>>>;
  readonly conditionDefaults: Readonly<Record<string, Omit<MixResultGuidance, "takeawayThen">>>;
  readonly fixedRephraseByModule: Readonly<Record<string, readonly FixedRephraseCandidate[]>>;
  readonly starterPocketLines: readonly {
    readonly id: string;
    readonly sourceModuleId: string;
    readonly ifCondition: string;
    readonly thenAction: string;
    readonly settingTag: string;
  }[];
}

export type UncheckedMediaProfile = ModuleMediaProfileCommon & {
  readonly riskTier: RiskTier;
  readonly matchedSlots: readonly MediaSlot[];
  readonly animationId?: string;
  readonly curatedScene?: CuratedSceneAsset;
  readonly soundCue?: SoundCueAsset;
};
