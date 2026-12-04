/**
 * 医療者版 V1a（5 症例・根拠台帳 32 件・動的図解 5 本）と、介入マップが参照する共通オントロジーの読み取り専用索引。
 * 当事者コード・端末内保存・暗号化・PersonalResource には一切触れない（境界テストで自動監視）。
 */
import rawAnimations from "../../data/clinician/animations/animations.json";
import rawC01 from "../../data/clinician/cases/C-01.json";
import rawC02 from "../../data/clinician/cases/C-02.json";
import rawC03 from "../../data/clinician/cases/C-03.json";
import rawC04 from "../../data/clinician/cases/C-04.json";
import rawC05 from "../../data/clinician/cases/C-05.json";
import rawSources from "../../data/clinician/evidence/sources.json";
import rawModules from "../../data/shared/modules.json";
import rawSisterApps from "../../data/shared/sister-apps.json";
import type { SisterAppRegistryEntry } from "../shared/ontology.ts";
import { parseModuleFile, parseSisterAppFile } from "../shared/parse.ts";
import type { UncheckedModule } from "../shared/validators.ts";
import type { AnimationDefinition, AnimationId, EvidenceSource, SyntheticCase } from "./model/caseTypes.ts";
import { parseAnimationFile, parseCaseFile, parseSourceFile } from "./model/parseContent.ts";
import type { SyntheticCaseId } from "./model/types.ts";

export interface ComingSoonCase {
  readonly id: SyntheticCaseId;
  readonly clinicalLevel: string;
  readonly workingTitle: string;
}

/** Phase 3（V1b）で追加する予定の 5 症例（spec/SPEC-clinician-formulation-os.md 第 5.1 節）。 */
export const V1B_COMING_SOON: readonly ComingSoonCase[] = [
  { id: "C-06", clinicalLevel: "器質性・身体因性疾患", workingTitle: "意欲低下と易疲労でうつ病が疑われたが身体因が背景にある 40 代" },
  { id: "C-07", clinicalLevel: "依存症・嗜癖", workingTitle: "飲酒（または行動嗜癖）を減らしたいと思いながら夜間に反復する 40 代" },
  { id: "C-08", clinicalLevel: "発達障害", workingTitle: "成人後に職場のマルチタスクと感覚負荷で二次障害を呈した 20 代後半" },
  { id: "C-09", clinicalLevel: "生活機能・回復期", workingTitle: "夕方の疲労と窓口回避で楽しみや用事から遠ざかっている 30 代" },
  { id: "C-10", clinicalLevel: "独立安全境界例", workingTitle: "継続的な威圧・ハラスメントを受けながら自責して受診した 30 代" },
];

const RAW_V1A_FILES: readonly (readonly [string, unknown])[] = [
  ["C-01.json", rawC01],
  ["C-02.json", rawC02],
  ["C-03.json", rawC03],
  ["C-04.json", rawC04],
  ["C-05.json", rawC05],
];

export const V1A_CASES: readonly SyntheticCase[] = RAW_V1A_FILES.flatMap(([fileName, raw]) => {
  const parsed = parseCaseFile(raw, fileName);
  return parsed.value === undefined ? [] : [parsed.value];
});

const parsedSources = parseSourceFile(rawSources).value?.sources ?? [];
export const EVIDENCE_SOURCES_BY_ID: ReadonlyMap<string, EvidenceSource> = new Map(parsedSources.map((source) => [source.id, source]));

const parsedAnimations = parseAnimationFile(rawAnimations).value?.animations ?? [];
export const ANIMATIONS_BY_ID: ReadonlyMap<AnimationId, AnimationDefinition> = new Map(parsedAnimations.map((item) => [item.id, item]));

const parsedModules = parseModuleFile(rawModules).value.modules;
export const SHARED_MODULES_BY_ID: ReadonlyMap<string, UncheckedModule> = new Map(parsedModules.map((item) => [item.id, item]));

const parsedSisterApps = parseSisterAppFile(rawSisterApps).value.apps;
export const SISTER_APPS_BY_ID: ReadonlyMap<string, SisterAppRegistryEntry> = new Map(parsedSisterApps.map((item) => [item.appId, item]));
