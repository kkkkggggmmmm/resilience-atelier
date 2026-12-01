/**
 * 画面のプレースホルダが使う共通データ。v2/data/shared/ の 3 ファイルを、validate:ontology と同じ検査に一度だけかけ、
 * 当事者の棚ごとの件数も数えておく（ホーム画面の「棚」に、実際のデータの数を出すため）。
 */
import forbiddenPhrases from "../../data/shared/forbidden-phrases.json";
import modules from "../../data/shared/modules.json";
import sisterApps from "../../data/shared/sister-apps.json";
import type { PatientShelf } from "../shared/ontology.ts";
import { checkOntology } from "../shared/ontologyCheck.ts";
import { parseModuleFile } from "../shared/parse.ts";

export const ONTOLOGY_REPORT = checkOntology({ modules, sisterApps, forbiddenPhrases });

const counts = { body_foundation: 0, mind_space: 0, relation_boundary: 0, action_friction: 0, care_safety: 0 } satisfies Record<
  PatientShelf,
  number
>;
for (const module of parseModuleFile(modules).value.modules) {
  counts[module.patientShelf] += 1;
}

/** 棚ごとのモジュール数。 */
export const SHELF_COUNTS: Readonly<Record<PatientShelf, number>> = counts;
