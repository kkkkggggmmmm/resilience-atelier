/**
 * `npm run validate:ontology` の中身。読み込み済みの 3 つのデータファイル（JSON）を、
 * 形（SCHEMA）→ 6 ルール → 網羅（COVERAGE）の順にまとめて検査し、問題の一覧と「何を何件検査したか」の集計を返す。
 * ファイルの読み込みと画面への表示は scripts/validate-ontology.ts が受け持つ。
 */
import { compileDictionary, type CompiledDictionary, type ForbiddenPhraseDictionary } from "./forbiddenPhrases.ts";
import { isRecord } from "./guards.ts";
import { issue, type OntologyIssue } from "./issues.ts";
import {
  KNOWN_SISTER_APP_IDS,
  LEGACY_CARD_IDS,
  LEGACY_LIFE_THEMES,
  LEGACY_MATERIAL_IDS,
  PATIENT_SHELVES,
  RISK_TIERS,
  type RiskTier,
  type SisterAppRegistry,
} from "./ontology.ts";
import { parseForbiddenPhraseFile, parseModuleFile, parseSisterAppFile } from "./parse.ts";
import { findPersonalResourceMarkers, validateModules, validateSisterAppRegistry, type UncheckedModule } from "./validators.ts";

/** 検査にかける 3 つのデータファイルの中身（JSON を読み込んだだけの、まだ形を確かめていない値）。 */
export interface OntologySources {
  readonly modules: unknown;
  readonly sisterApps: unknown;
  readonly forbiddenPhrases: unknown;
}

export interface CoverageCount {
  readonly covered: number;
  readonly total: number;
}

/** 何を何件検査したか。違反ではないが知らせておくこと（未レビュー件数など）も含む。 */
export interface OntologySummary {
  readonly modules: number;
  readonly tiers: Readonly<Record<RiskTier, number>>;
  readonly shelves: CoverageCount;
  readonly themes: CoverageCount;
  readonly cards: CoverageCount;
  readonly materials: CoverageCount;
  readonly sisterApps: number;
  readonly topics: number;
  readonly phrases: number;
  readonly categories: number;
  readonly medicalReviewNotRun: number;
  readonly readerCheckNotRun: number;
  readonly emptySourceIds: number;
}

export interface OntologyReport {
  readonly issues: readonly OntologyIssue[];
  readonly summary: OntologySummary;
}

/**
 * 網羅の検査: 5 つの棚・3 つのリスク区分・8 つの生活テーマ・4 教材のそれぞれに少なくとも 1 つのモジュールがあり、
 * 現行 12 カードはそれぞれちょうど 1 つのモジュールに対応し（逆引きが一つに決まる）、既知の姉妹アプリがレジストリにあること。
 */
export function checkCoverage(modules: readonly UncheckedModule[], registry: SisterAppRegistry): OntologyIssue[] {
  const issues: OntologyIssue[] = [];
  const requireEach = (all: readonly string[], present: readonly string[], path: string, message: (id: string) => string): void => {
    const seen = new Set(present);
    for (const id of all) {
      if (!seen.has(id)) {
        issues.push(issue("COVERAGE", id, path, message(id)));
      }
    }
  };

  requireEach(PATIENT_SHELVES, modules.map((module) => module.patientShelf), "patientShelf", (id) => `当事者の棚「${id}」に属するモジュールがありません。`);
  requireEach(RISK_TIERS, modules.map((module) => module.riskTier), "riskTier", (id) => `リスク区分「${id}」のモジュールがありません。`);
  requireEach(
    LEGACY_LIFE_THEMES,
    modules.flatMap((module) => module.legacyThemes),
    "legacyThemes",
    (id) => `生活テーマ「${id}」から逆引きできるモジュールがありません。`,
  );
  for (const card of LEGACY_CARD_IDS) {
    const owners = modules.filter((module) => (module.legacyCardIds ?? []).includes(card)).map((module) => module.id);
    if (owners.length === 0) {
      issues.push(issue("COVERAGE", card, "legacyCardIds", `現行カード「${card}」から逆引きできるモジュールがありません。`));
    } else if (owners.length > 1) {
      issues.push(
        issue(
          "COVERAGE",
          card,
          "legacyCardIds",
          `現行カード「${card}」が複数のモジュール（${owners.join("、")}）に対応しています。逆引きが一つに決まるよう、1 つにまとめてください。`,
        ),
      );
    }
  }
  requireEach(
    LEGACY_MATERIAL_IDS,
    modules.flatMap((module) => module.legacyMaterialIds ?? []),
    "legacyMaterialIds",
    (id) => `現行教材「${id}」から逆引きできるモジュールがありません。`,
  );
  requireEach(
    KNOWN_SISTER_APP_IDS,
    registry.apps.map((app) => app.appId),
    "apps",
    (id) => `姉妹アプリ「${id}」がレジストリに登録されていません。`,
  );
  return issues;
}

/**
 * ルール 6（データファイル側）: ファイルのどこかに PersonalResource（origin: "personal_resource"）が紛れ込んでいないか。
 * 形の検査より前に、読み込んだままの値を調べる（知らない項目に隠れていても見つけるため）。
 * 対象（target）は、それを含むモジュール等の ID。ID が読めなければ位置（例: modules[3]）かファイル名。
 */
function scanForPersonalResources(raw: unknown, fileName: string, listKey: string, idKey: string): OntologyIssue[] {
  if (!isRecord(raw)) {
    return [];
  }
  const issues: OntologyIssue[] = [];
  const report = (target: string, path: string): void => {
    issues.push(
      issue(
        "R6_PERSONAL_RESOURCE_BOUNDARY",
        target,
        path,
        "監修データのファイルに PersonalResource（本人の暮らしの支え）が混ざっています。端末の外へ出さないデータなので、取り除いてください。",
      ),
    );
  };
  if (raw.origin === "personal_resource") {
    report(fileName, "(root)");
  }
  for (const [key, value] of Object.entries(raw)) {
    if (key === listKey && Array.isArray(value)) {
      value.forEach((item: unknown, index) => {
        const at = `${listKey}[${String(index)}]`;
        const id = isRecord(item) ? item[idKey] : undefined;
        const target = typeof id === "string" && id !== "" ? id : at;
        for (const path of findPersonalResourceMarkers(item, at)) {
          report(target, path);
        }
      });
    } else {
      for (const path of findPersonalResourceMarkers(value, key)) {
        report(fileName, path);
      }
    }
  }
  return issues;
}

function summarize(
  modules: readonly UncheckedModule[],
  registry: SisterAppRegistry,
  dictionary: ForbiddenPhraseDictionary,
): OntologySummary {
  const count = (all: readonly string[], present: readonly string[]): CoverageCount => {
    const seen = new Set(present);
    return { covered: all.filter((id) => seen.has(id)).length, total: all.length };
  };
  const tiers = { TIER_1_SELF_SKILL: 0, TIER_2_CONDITIONAL_SKILL: 0, TIER_3_CONSULT_SAFETY_ONLY: 0 } satisfies Record<RiskTier, number>;
  for (const module of modules) {
    tiers[module.riskTier] += 1;
  }
  return {
    modules: modules.length,
    tiers,
    shelves: count(PATIENT_SHELVES, modules.map((module) => module.patientShelf)),
    themes: count(LEGACY_LIFE_THEMES, modules.flatMap((module) => module.legacyThemes)),
    cards: count(LEGACY_CARD_IDS, modules.flatMap((module) => module.legacyCardIds ?? [])),
    materials: count(LEGACY_MATERIAL_IDS, modules.flatMap((module) => module.legacyMaterialIds ?? [])),
    sisterApps: registry.apps.length,
    topics: registry.apps.reduce((sum, app) => sum + app.topics.length, 0),
    phrases: dictionary.phrases.length,
    categories: new Set(dictionary.phrases.map((phrase) => phrase.category)).size,
    medicalReviewNotRun: modules.filter((module) => module.reviewStatus.medicalReview === "NOT_RUN").length,
    readerCheckNotRun: modules.filter((module) => module.reviewStatus.readerCheck === "NOT_RUN").length,
    emptySourceIds: modules.filter((module) => module.clinicianSpec.sourceIds.length === 0).length,
  };
}

/** 3 つのデータファイルをまとめて検査する。問題がなければ issues は空配列。 */
export function checkOntology(sources: OntologySources): OntologyReport {
  const issues: OntologyIssue[] = [
    ...scanForPersonalResources(sources.modules, "modules.json", "modules", "id"),
    ...scanForPersonalResources(sources.sisterApps, "sister-apps.json", "apps", "appId"),
    ...scanForPersonalResources(sources.forbiddenPhrases, "forbidden-phrases.json", "phrases", "id"),
  ];

  const phraseFile = parseForbiddenPhraseFile(sources.forbiddenPhrases);
  issues.push(...phraseFile.issues);
  const compiled = compileDictionary(phraseFile.value);
  if (!compiled.ok) {
    issues.push(...compiled.error);
  }
  // 辞書が自己検査に通らないときは、その問題で必ず失敗させたうえで、ほかのルールの検査だけを続ける（ルール 3 は検査できない）。
  const dictionary: CompiledDictionary = compiled.ok ? compiled.value : { version: phraseFile.value.version, phrases: [] };

  const registryFile = parseSisterAppFile(sources.sisterApps);
  const registry = registryFile.value;
  issues.push(...registryFile.issues, ...validateSisterAppRegistry(registry));

  const moduleFile = parseModuleFile(sources.modules);
  const modules = moduleFile.value.modules;
  issues.push(...moduleFile.issues, ...validateModules(modules, { dictionary, registry }), ...checkCoverage(modules, registry));

  return { issues, summary: summarize(modules, registry, phraseFile.value) };
}
