/**
 * 当事者版ワークスペース用の単一データ読込口（v2/data/shared/ ＋ v2/data/patient/）。
 * - 医療者版の症例（v2/data/clinician/）には一切接続しない。
 * - 共通オントロジーの modules.json を読み込み、TIER_3 の allowSelfPractice === false を確認したうえで SharedModule[] として公開する。
 */
import profilesRaw from "../../data/patient/media/profiles.json";
import scenariosRaw from "../../data/patient/mix/scenarios.json";
import tonesRaw from "../../data/patient/tones/tones.json";
import forbiddenPhrasesRaw from "../../data/shared/forbidden-phrases.json";
import modulesRaw from "../../data/shared/modules.json";
import sisterAppsRaw from "../../data/shared/sister-apps.json";
import { compileDictionary, type CompiledDictionary } from "../shared/forbiddenPhrases.ts";
import type { LegacyLifeTheme, PersonalResourceKind, SharedModule, SisterAppRegistryEntry } from "../shared/ontology.ts";
import { parseForbiddenPhraseFile, parseModuleFile, parseSisterAppFile } from "../shared/parse.ts";
import type { UncheckedModule } from "../shared/validators.ts";
import type {
  ModuleMediaProfile,
  PatientAnimationId,
  PatientMechanismDiagram,
  PatientMediaCatalog,
  PatientMixAndRephraseSeed,
  PatientToneDictionary,
} from "./model/types.ts";

export function narrowToSharedModules(raw: readonly UncheckedModule[]): readonly SharedModule[] {
  return raw.map((item): SharedModule => {
    if (item.riskTier === "TIER_3_CONSULT_SAFETY_ONLY") {
      if (item.patientCopy.allowSelfPractice) {
        throw new Error(`TIER_3 モジュール ${item.id} で allowSelfPractice が true になっています。`);
      }
      return {
        ...item,
        riskTier: "TIER_3_CONSULT_SAFETY_ONLY",
        patientCopy: { ...item.patientCopy, allowSelfPractice: false },
      };
    }
    return {
      ...item,
      riskTier: item.riskTier,
      patientCopy: item.patientCopy,
    };
  });
}

const parsedModules = parseModuleFile(modulesRaw);
if (parsedModules.issues.length > 0) {
  throw new Error(`modules.json の読み込みに失敗しました: ${parsedModules.issues[0]?.message ?? ""}`);
}

const parsedPhrases = parseForbiddenPhraseFile(forbiddenPhrasesRaw);
const compiledDict = compileDictionary(parsedPhrases.value);
if (!compiledDict.ok) {
  throw new Error("forbidden-phrases.json のコンパイルに失敗しました。");
}

const parsedSisterApps = parseSisterAppFile(sisterAppsRaw);

export const PATIENT_MODULES: readonly SharedModule[] = narrowToSharedModules(parsedModules.value.modules);
export const PATIENT_FORBIDDEN_DICTIONARY: CompiledDictionary = compiledDict.value;
export const PATIENT_SISTER_APPS: readonly SisterAppRegistryEntry[] = parsedSisterApps.value.apps;
export const PATIENT_MEDIA_CATALOG: PatientMediaCatalog = profilesRaw as unknown as PatientMediaCatalog;
export const PATIENT_TONES: PatientToneDictionary = tonesRaw;
export const PATIENT_SCENARIOS: PatientMixAndRephraseSeed = scenariosRaw;

const PROFILE_BY_MODULE = new Map<string, ModuleMediaProfile>(
  PATIENT_MEDIA_CATALOG.profiles.map((profile) => [profile.moduleId, profile]),
);
const ANIMATION_BY_ID = new Map<PatientAnimationId, PatientMechanismDiagram>(
  PATIENT_MEDIA_CATALOG.animations.map((anim) => [anim.id, anim]),
);

export const getProfileForModule = (moduleId: string): ModuleMediaProfile | undefined => PROFILE_BY_MODULE.get(moduleId);
export const getPatientAnimation = (id: PatientAnimationId): PatientMechanismDiagram | undefined => ANIMATION_BY_ID.get(id);

export const LEGACY_THEME_LABELS: Readonly<Record<LegacyLifeTheme, string>> = {
  body_capacity: "体と生活の余力",
  emotion_attention: "気持ち・注意・衝動",
  self_view: "自分への見方",
  relation_boundary: "関係・所属・境界",
  joy_meaning: "楽しみ・役割・意味",
  environment_system: "生活問題・環境・制度",
  avoidance_memory: "避けていた活動（日常範囲）",
  crisis_support: "不調への備え・危機時の支え",
};

export const PERSONAL_RESOURCE_KIND_LABELS: Readonly<Record<PersonalResourceKind, string>> = {
  habit: "いつもの習慣",
  person: "安心できる人",
  place: "落ち着く場所",
  joy: "楽しみ・音楽",
  system: "頼れる制度・メモ",
};
