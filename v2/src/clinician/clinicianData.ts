/**
 * 医療者版 V1（全 10 症例［V1a 5 本 + V1b 5 本］・根拠台帳 48 件・動的図解 5 本）と、
 * 介入マップが参照する共通オントロジーの読み取り専用索引。
 * 当事者コード・端末内保存・暗号化・PersonalResource には一切触れない（境界テストで自動監視）。
 */
import rawAnimations from "../../data/clinician/animations/animations.json";
import rawC01 from "../../data/clinician/cases/C-01.json";
import rawC02 from "../../data/clinician/cases/C-02.json";
import rawC03 from "../../data/clinician/cases/C-03.json";
import rawC04 from "../../data/clinician/cases/C-04.json";
import rawC05 from "../../data/clinician/cases/C-05.json";
import rawC06 from "../../data/clinician/cases/C-06.json";
import rawC07 from "../../data/clinician/cases/C-07.json";
import rawC08 from "../../data/clinician/cases/C-08.json";
import rawC09 from "../../data/clinician/cases/C-09.json";
import rawC10 from "../../data/clinician/cases/C-10.json";
import rawSources from "../../data/clinician/evidence/sources.json";
import rawModules from "../../data/shared/modules.json";
import rawSisterApps from "../../data/shared/sister-apps.json";
import type { SisterAppRegistryEntry } from "../shared/ontology.ts";
import { parseModuleFile, parseSisterAppFile } from "../shared/parse.ts";
import type { UncheckedModule } from "../shared/validators.ts";
import type { AnimationDefinition, AnimationId, EvidenceSource, SyntheticCase } from "./model/caseTypes.ts";
import { parseAnimationFile, parseCaseFile, parseSourceFile } from "./model/parseContent.ts";

const RAW_V1_FILES: readonly (readonly [string, unknown])[] = [
  ["C-01.json", rawC01],
  ["C-02.json", rawC02],
  ["C-03.json", rawC03],
  ["C-04.json", rawC04],
  ["C-05.json", rawC05],
  ["C-06.json", rawC06],
  ["C-07.json", rawC07],
  ["C-08.json", rawC08],
  ["C-09.json", rawC09],
  ["C-10.json", rawC10],
];

export const V1_CASES: readonly SyntheticCase[] = RAW_V1_FILES.flatMap(([fileName, raw]) => {
  const parsed = parseCaseFile(raw, fileName);
  return parsed.value === undefined ? [] : [parsed.value];
});

export const V1A_CASES: readonly SyntheticCase[] = V1_CASES.filter((item) => item.batch === "V1a");
export const V1B_CASES: readonly SyntheticCase[] = V1_CASES.filter((item) => item.batch === "V1b");

const parsedSources = parseSourceFile(rawSources).value?.sources ?? [];
export const EVIDENCE_SOURCES_BY_ID: ReadonlyMap<string, EvidenceSource> = new Map(parsedSources.map((source) => [source.id, source]));

const parsedAnimations = parseAnimationFile(rawAnimations).value?.animations ?? [];
export const ANIMATIONS_BY_ID: ReadonlyMap<AnimationId, AnimationDefinition> = new Map(parsedAnimations.map((item) => [item.id, item]));

const parsedModules = parseModuleFile(rawModules).value.modules;
export const SHARED_MODULES_BY_ID: ReadonlyMap<string, UncheckedModule> = new Map(parsedModules.map((item) => [item.id, item]));

const parsedSisterApps = parseSisterAppFile(rawSisterApps).value.apps;
export const SISTER_APPS_BY_ID: ReadonlyMap<string, SisterAppRegistryEntry> = new Map(parsedSisterApps.map((item) => [item.appId, item]));
