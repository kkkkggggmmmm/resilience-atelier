/**
 * 共通オントロジーの自動違反検知（spec/SPEC-shared-ontology.md 第 6.3 節の 6 ルール）。
 * どの関数も例外を投げず、問題を `OntologyIssue` の配列で返す（問題がなければ空配列）。
 */
import {
  SAFETY_FIRST_CASE_IDS,
  type EvidenceLevel,
  type InterventionMapRow,
} from "../clinician/model/types.ts";
import { findForbiddenAssertions, type CompiledDictionary } from "./forbiddenPhrases.ts";
import { isBlank, isRecord } from "./guards.ts";
import { issue, ONTOLOGY_RULES, type OntologyIssue, type OntologyRuleId } from "./issues.ts";
import {
  PERSONAL_RESOURCE_FORBIDDEN_KEYS,
  PERSONAL_RESOURCE_KINDS,
  SISTER_APP_QUERY_KEYS,
  SISTER_APP_REFERRER,
  type RiskTier,
  type SelfSkillPatientCopy,
  type SharedModuleCommon,
  type SisterAppLink,
  type SisterAppRegistry,
} from "./ontology.ts";

export { ONTOLOGY_RULES, type OntologyIssue, type OntologyRuleId };

/**
 * 形は整っているが、まだルール検査を通っていないモジュール。
 * TIER_3 でも allowSelfPractice を boolean のまま持てるので、違反データをそのまま検査にかけられる。
 */
export type UncheckedModule = SharedModuleCommon & { riskTier: RiskTier; patientCopy: SelfSkillPatientCopy };

export interface ModuleValidationContext {
  dictionary: CompiledDictionary;
  registry: SisterAppRegistry;
}

/** 当事者コピーでの断定を禁じる証拠水準（ルール 3）。 */
export const ASSERTION_RESTRICTED_LEVELS: readonly EvidenceLevel[] = ["L3_WORKING_HYPOTHESIS", "L4_INTERPRETIVE_FRAME"];

/** モジュール ID の形（例: "mod-pause-reply"）。 */
export const MODULE_ID_PATTERN = /^mod-[a-z0-9]+(?:-[a-z0-9]+)*$/u;
/** 姉妹アプリの固定テーマ識別子の形（小文字英数字とハイフンのみ）。 */
export const TOPIC_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const TOPIC_SLUG_MAX_LENGTH = 48;

const TIER_3 = "TIER_3_CONSULT_SAFETY_ONLY";

// ------------------------------------------------------------------ rule 1
function checkTier3SelfPractice(module: UncheckedModule): OntologyIssue[] {
  if (module.riskTier !== TIER_3) {
    return [];
  }
  const issues: OntologyIssue[] = [];
  if (module.patientCopy.allowSelfPractice) {
    issues.push(
      issue(
        "R1_TIER3_SELF_PRACTICE",
        module.id,
        "patientCopy.allowSelfPractice",
        "TIER_3（相談・安全のみ）のモジュールはセルフ練習を許可できません。allowSelfPractice を false にしてください。",
      ),
    );
  }
  module.sisterApps.forEach((link, index) => {
    if (link.targetAudience !== "clinician") {
      issues.push(
        issue(
          "R1_TIER3_SELF_PRACTICE",
          module.id,
          `sisterApps[${String(index)}]`,
          `TIER_3（相談・安全のみ）のモジュールから、当事者が使う実践アプリ「${link.appId}」へはつなげません。`,
        ),
      );
    }
  });
  return issues;
}

// ------------------------------------------------------------------ rule 2
function checkTier2SafetyCopy(module: UncheckedModule): OntologyIssue[] {
  if (module.riskTier !== "TIER_2_CONDITIONAL_SKILL") {
    return [];
  }
  const issues: OntologyIssue[] = [];
  const copy: Record<string, unknown> = { ...module.patientCopy };
  if (isBlank(copy.whenNotToUse)) {
    issues.push(
      issue(
        "R2_TIER2_SAFETY_COPY",
        module.id,
        "patientCopy.whenNotToUse",
        "TIER_2 のモジュールには「合わない条件・中止してよい条件」（whenNotToUse）が必要です。",
      ),
    );
  }
  const alternatives: unknown = copy.alternatives;
  if (!Array.isArray(alternatives) || alternatives.length === 0) {
    issues.push(
      issue(
        "R2_TIER2_SAFETY_COPY",
        module.id,
        "patientCopy.alternatives",
        "TIER_2 のモジュールには、合わない時の代案（休む・頼る・見送る等）が少なくとも 1 つ必要です。",
      ),
    );
  } else {
    alternatives.forEach((alternative: unknown, index) => {
      if (isBlank(alternative)) {
        issues.push(
          issue("R2_TIER2_SAFETY_COPY", module.id, `patientCopy.alternatives[${String(index)}]`, "空の代案は数えられません。"),
        );
      }
    });
  }
  return issues;
}

// ------------------------------------------------------------------ rule 3
/** 当事者コピーの各欄を、パスと値の組で取り出す（実行時に形が崩れていても落ちないよう、値は unknown で扱う）。 */
function patientCopyFields(module: UncheckedModule): [string, unknown][] {
  const copy: Record<string, unknown> = { ...module.patientCopy };
  const fields: [string, unknown][] = [];
  for (const key of ["headline", "metaphor", "whenUseful", "whenNotToUse"]) {
    if (copy[key] !== undefined) {
      fields.push([`patientCopy.${key}`, copy[key]]);
    }
  }
  for (const key of ["alternatives", "oneLiners"]) {
    const list = copy[key];
    if (Array.isArray(list)) {
      list.forEach((value: unknown, index) => fields.push([`patientCopy.${key}[${String(index)}]`, value]));
    }
  }
  return fields;
}

function checkForbiddenAssertions(module: UncheckedModule, dictionary: CompiledDictionary): OntologyIssue[] {
  const level = module.clinicianSpec.evidenceLevel;
  if (!ASSERTION_RESTRICTED_LEVELS.includes(level) && module.riskTier !== TIER_3) {
    return [];
  }
  const issues: OntologyIssue[] = [];
  for (const [path, value] of patientCopyFields(module)) {
    if (typeof value !== "string") {
      continue;
    }
    for (const hit of findForbiddenAssertions(value, dictionary)) {
      issues.push(
        issue(
          "R3_FORBIDDEN_ASSERTION",
          module.id,
          path,
          `禁止断定表現「${hit.matched}」（${hit.phraseId}・${hit.category}）が含まれています。` +
            `${level}・${module.riskTier} の当事者コピーでは、効果・原因・服薬判断・診断を断定しないでください。`,
        ),
      );
    }
  }
  return issues;
}

// ------------------------------------------------------------------ rule 4
/** 固定テーマ識別子の形（小文字英数字とハイフン、48 字以内）か。個人に結びつく値を載せられない形に限る。 */
export const isTopicSlug = (slug: string): boolean => TOPIC_SLUG_PATTERN.test(slug) && slug.length <= TOPIC_SLUG_MAX_LENGTH;

const parseUrl = (url: string): URL | undefined => {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
};

/** どの URL にも共通する問題（https 以外・認証情報・フラグメント）。 */
function basicUrlProblems(parsed: URL): string[] {
  const problems: string[] = [];
  if (parsed.protocol !== "https:") {
    problems.push(`https 以外の方式（${parsed.protocol}）は使えません。`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    problems.push("URL に認証情報を含めてはいけません。");
  }
  if (parsed.hash !== "") {
    problems.push("URL のフラグメント（# 以降）に情報を載せてはいけません。");
  }
  return problems;
}

/** 姉妹アプリへのディープリンク URL の問題点を、人が読める文で返す（問題がなければ空配列）。 */
export function inspectDeepLink(url: string, topicSlug: string): string[] {
  const parsed = parseUrl(url);
  if (parsed === undefined) {
    return [`URL として読めません（${url}）。`];
  }
  const problems = basicUrlProblems(parsed);
  const allowed: readonly string[] = SISTER_APP_QUERY_KEYS;
  const seen = new Set<string>();
  for (const [key, value] of parsed.searchParams) {
    if (!allowed.includes(key)) {
      problems.push(`許可されていないクエリ「${key}」があります（許可は ${SISTER_APP_QUERY_KEYS.join("・")} だけ）。`);
      continue;
    }
    if (seen.has(key)) {
      problems.push(`クエリ「${key}」が重複しています。`);
    }
    seen.add(key);
    if (key === "from" && value !== SISTER_APP_REFERRER) {
      problems.push(`from は固定値「${SISTER_APP_REFERRER}」でなければなりません。`);
    }
    if (key === "topic" && value !== topicSlug) {
      problems.push(`topic（${value}）が topicSlug（${topicSlug}）と一致しません。`);
    }
  }
  for (const key of SISTER_APP_QUERY_KEYS) {
    if (!seen.has(key)) {
      problems.push(`クエリ「${key}」がありません。`);
    }
  }
  return problems;
}

/** ルール 4: 姉妹アプリへのリンクが固定テーマ以外の情報を運ばず、境界案内を持つこと。 */
export function validateSisterAppLink(link: SisterAppLink, owner: string, path = "sisterApps"): OntologyIssue[] {
  const issues: OntologyIssue[] = [];
  if (!isTopicSlug(link.topicSlug)) {
    issues.push(
      issue(
        "R4_SISTER_APP_LINK",
        owner,
        `${path}.topicSlug`,
        `topicSlug「${link.topicSlug}」は固定テーマ識別子（小文字英数字とハイフン、${String(TOPIC_SLUG_MAX_LENGTH)} 字以内）ではありません。`,
      ),
    );
  }
  if (isBlank(link.boundaryNotice)) {
    issues.push(
      issue("R4_SISTER_APP_LINK", owner, `${path}.boundaryNotice`, "別アプリへ移ることを伝える境界案内（boundaryNotice）が必要です。"),
    );
  }
  if (link.launchUrl !== undefined) {
    for (const problem of inspectDeepLink(link.launchUrl, link.topicSlug)) {
      issues.push(issue("R4_SISTER_APP_LINK", owner, `${path}.launchUrl`, problem));
    }
  }
  return issues;
}

/** レジストリに登録する基準 URL の問題点。クエリも持たない（from と topic は、リンクを作るときに付ける）。 */
export function inspectBaseUrl(url: string): string[] {
  const parsed = parseUrl(url);
  if (parsed === undefined) {
    return [`URL として読めません（${url}）。`];
  }
  const problems = basicUrlProblems(parsed);
  if (parsed.search !== "") {
    problems.push("基準 URL にクエリ（? 以降）を書いてはいけません。from と topic は、リンクを作るときに付けます。");
  }
  return problems;
}

/** ルール 4（レジストリ側）: 登録内容そのものが、境界案内・固定テーマ識別子・無害な基準 URL を満たすこと。 */
export function validateSisterAppRegistry(registry: SisterAppRegistry): OntologyIssue[] {
  const issues: OntologyIssue[] = [];
  for (const app of registry.apps) {
    if (isBlank(app.boundaryNotice)) {
      issues.push(
        issue("R4_SISTER_APP_LINK", app.appId, "boundaryNotice", "別アプリへ移ることを伝える境界案内（boundaryNotice）が必要です。"),
      );
    }
    app.topics.forEach((topic, index) => {
      if (!isTopicSlug(topic.topicSlug)) {
        issues.push(
          issue(
            "R4_SISTER_APP_LINK",
            app.appId,
            `topics[${String(index)}].topicSlug`,
            `テーマ識別子「${topic.topicSlug}」は固定テーマ識別子（小文字英数字とハイフン、${String(TOPIC_SLUG_MAX_LENGTH)} 字以内）ではありません。`,
          ),
        );
      }
    });
    if (app.launchUrl !== undefined) {
      for (const problem of inspectBaseUrl(app.launchUrl)) {
        issues.push(issue("R4_SISTER_APP_LINK", app.appId, "launchUrl", problem));
      }
    }
  }
  return issues;
}

// ------------------------------------------------------------------ rule 5
const sameDestination = (a: string, b: string): boolean => {
  const left = parseUrl(a);
  const right = parseUrl(b);
  return left !== undefined && right !== undefined && left.origin === right.origin && left.pathname === right.pathname;
};

/** ルール 5（モジュール側）: リンク先のアプリとテーマがレジストリに登録され、表示内容がレジストリと一致すること。 */
function checkSisterAppRegistration(
  link: SisterAppLink,
  owner: string,
  path: string,
  registry: SisterAppRegistry,
): OntologyIssue[] {
  const entry = registry.apps.find((app) => app.appId === link.appId);
  if (entry === undefined) {
    return [issue("R5_REFERENCE_INTEGRITY", owner, `${path}.appId`, `姉妹アプリ「${link.appId}」はレジストリに登録されていません。`)];
  }
  const issues: OntologyIssue[] = [];
  if (!entry.topics.some((topic) => topic.topicSlug === link.topicSlug)) {
    issues.push(
      issue("R5_REFERENCE_INTEGRITY", owner, `${path}.topicSlug`, `テーマ「${link.topicSlug}」は「${link.appId}」に登録されていません。`),
    );
  }
  for (const key of ["displayName", "targetAudience", "boundaryNotice"] as const) {
    if (link[key] !== entry[key]) {
      issues.push(
        issue("R5_REFERENCE_INTEGRITY", owner, `${path}.${key}`, `${key} がレジストリ（${link.appId}）の内容と一致しません。`),
      );
    }
  }
  if (link.launchUrl !== undefined) {
    if (entry.launchUrl === undefined) {
      issues.push(
        issue(
          "R5_REFERENCE_INTEGRITY",
          owner,
          `${path}.launchUrl`,
          `「${link.appId}」は未稼働です。リンクは無効にし、参照ラベルだけを表示してください（launchUrl を書かない）。`,
        ),
      );
    } else if (!sameDestination(link.launchUrl, entry.launchUrl)) {
      issues.push(
        issue("R5_REFERENCE_INTEGRITY", owner, `${path}.launchUrl`, "リンク先がレジストリに登録された URL と異なります。"),
      );
    }
  }
  return issues;
}

/**
 * ルール 5（医療者版側）: 介入マップが登録済みのモジュール・姉妹アプリだけを参照し、
 * 安全を最優先する症例（C-03・C-06・C-10）では、最初につなぐ当事者モジュールが TIER_3 であること。
 */
export function validateInterventionMapRefs(
  rows: readonly InterventionMapRow[],
  modules: readonly Pick<UncheckedModule, "id" | "riskTier">[],
  registry: SisterAppRegistry,
): OntologyIssue[] {
  const tierOf = new Map<string, RiskTier>(modules.map((module) => [module.id, module.riskTier]));
  const appIds = new Set(registry.apps.map((app) => app.appId));
  const issues: OntologyIssue[] = [];

  rows.forEach((row, rowIndex) => {
    row.patientModuleIds.forEach((moduleId, index) => {
      if (!tierOf.has(moduleId)) {
        issues.push(
          issue(
            "R5_REFERENCE_INTEGRITY",
            row.caseId,
            `interventionMap[${String(rowIndex)}].patientModuleIds[${String(index)}]`,
            `未登録のモジュール「${moduleId}」を参照しています。`,
          ),
        );
      }
    });
    row.sisterAppIds.forEach((appId, index) => {
      if (!appIds.has(appId)) {
        issues.push(
          issue(
            "R5_REFERENCE_INTEGRITY",
            row.caseId,
            `interventionMap[${String(rowIndex)}].sisterAppIds[${String(index)}]`,
            `未登録の姉妹アプリ「${appId}」を参照しています。`,
          ),
        );
      }
    });
  });

  for (const caseId of SAFETY_FIRST_CASE_IDS) {
    const caseRows = rows.filter((row) => row.caseId === caseId);
    if (caseRows.length === 0) {
      continue;
    }
    const connected = caseRows.filter((row) => row.patientModuleIds.length > 0);
    if (connected.length === 0) {
      issues.push(
        issue(
          "R5_REFERENCE_INTEGRITY",
          caseId,
          "interventionMap",
          `${caseId} は安全を最優先する症例です。第一優先に TIER_3（相談・安全のみ）のモジュールをつないでください。`,
        ),
      );
      continue;
    }
    const first = Math.min(...connected.map((row) => row.priority));
    const notTier3 = connected
      .filter((row) => row.priority === first)
      .flatMap((row) => row.patientModuleIds)
      .filter((moduleId) => {
        const tier = tierOf.get(moduleId);
        return tier !== undefined && tier !== TIER_3;
      });
    if (notTier3.length > 0) {
      issues.push(
        issue(
          "R5_REFERENCE_INTEGRITY",
          caseId,
          `interventionMap(priority ${String(first)})`,
          `${caseId} の第一優先モジュール（${notTier3.join("、")}）が TIER_3（相談・安全のみ）ではありません。`,
        ),
      );
    }
  }
  return issues;
}

// ------------------------------------------------------------------ rule 6
/** 値の中に PersonalResource（origin: "personal_resource"）が紛れ込んでいる場所のパスを返す。 */
export function findPersonalResourceMarkers(value: unknown, path = "", seen = new WeakSet<object>()): string[] {
  if (typeof value !== "object" || value === null || seen.has(value)) {
    return [];
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown, index) => findPersonalResourceMarkers(item, `${path}[${String(index)}]`, seen));
  }
  const record = value as Record<string, unknown>;
  const found = record.origin === "personal_resource" ? [path === "" ? "(root)" : path] : [];
  for (const [key, child] of Object.entries(record)) {
    found.push(...findPersonalResourceMarkers(child, path === "" ? key : `${path}.${key}`, seen));
  }
  return found;
}

const PERSONAL_RESOURCE_KEYS = new Set(["id", "origin", "kind", "title", "whenUseful", "fallbackAlternative", "updatedAt"]);

/**
 * ルール 6（単体）: PersonalResource が監修済み教材の項目（clinicianSpec・証拠水準・採点）を持たず、
 * origin が "personal_resource" であること。あわせて形（必須項目）も確かめる。
 */
export function validatePersonalResourceBoundary(value: unknown, fallbackTarget = "personal-resource"): OntologyIssue[] {
  if (!isRecord(value)) {
    return [issue("SCHEMA", fallbackTarget, "", "PersonalResource はオブジェクトでなければなりません。")];
  }
  const target = typeof value.id === "string" && value.id !== "" ? value.id : fallbackTarget;
  const issues: OntologyIssue[] = [];
  if (value.origin !== "personal_resource") {
    issues.push(
      issue(
        "R6_PERSONAL_RESOURCE_BOUNDARY",
        target,
        "origin",
        "PersonalResource の origin は \"personal_resource\" でなければなりません（アトリエの見本と見分けるため）。",
      ),
    );
  }
  for (const key of PERSONAL_RESOURCE_FORBIDDEN_KEYS) {
    if (key in value) {
      issues.push(
        issue("R6_PERSONAL_RESOURCE_BOUNDARY", target, key, `PersonalResource に ${key} を持たせてはいけません（監修済み教材と混同させない）。`),
      );
    }
  }
  if (isBlank(value.id)) {
    issues.push(issue("SCHEMA", target, "id", "id が必要です。"));
  }
  const kinds: readonly unknown[] = PERSONAL_RESOURCE_KINDS;
  if (!kinds.includes(value.kind)) {
    issues.push(issue("SCHEMA", target, "kind", `kind は ${PERSONAL_RESOURCE_KINDS.join("・")} のどれかです。`));
  }
  for (const key of ["title", "whenUseful"] as const) {
    if (isBlank(value[key])) {
      issues.push(issue("SCHEMA", target, key, `${key} が必要です。`));
    }
  }
  if (value.fallbackAlternative !== undefined && typeof value.fallbackAlternative !== "string") {
    issues.push(issue("SCHEMA", target, "fallbackAlternative", "fallbackAlternative は文字列です。"));
  }
  if (typeof value.updatedAt !== "number" || !Number.isFinite(value.updatedAt)) {
    issues.push(issue("SCHEMA", target, "updatedAt", "updatedAt は数値（ミリ秒の時刻）です。"));
  }
  for (const key of Object.keys(value)) {
    const forbidden: readonly string[] = PERSONAL_RESOURCE_FORBIDDEN_KEYS;
    if (!PERSONAL_RESOURCE_KEYS.has(key) && !forbidden.includes(key)) {
      issues.push(issue("SCHEMA", target, key, `PersonalResource にない項目「${key}」があります。`));
    }
  }
  return issues;
}

// ------------------------------------------------------------------ all module rules
/**
 * モジュール群に、ルール 1〜6 のうちモジュール単位で確かめられるものをすべて当てる:
 * 1 TIER_3 のセルフ練習禁止／2 TIER_2 の合わない条件と代案／3 禁止断定表現／4 姉妹アプリリンクの無害性／
 * 5 姉妹アプリの登録・テーマ・表示内容の一致／6 PersonalResource の混入。あわせて ID の重複を確かめる。
 */
export function validateModules(modules: readonly UncheckedModule[], context: ModuleValidationContext): OntologyIssue[] {
  const issues: OntologyIssue[] = [];
  const ids = new Set<string>();
  for (const module of modules) {
    if (ids.has(module.id)) {
      issues.push(issue("SCHEMA", module.id, "id", "モジュール ID が重複しています。"));
    }
    ids.add(module.id);
    issues.push(...checkTier3SelfPractice(module), ...checkTier2SafetyCopy(module), ...checkForbiddenAssertions(module, context.dictionary));
    module.sisterApps.forEach((link, index) => {
      const path = `sisterApps[${String(index)}]`;
      issues.push(...validateSisterAppLink(link, module.id, path), ...checkSisterAppRegistration(link, module.id, path, context.registry));
    });
    for (const path of findPersonalResourceMarkers(module)) {
      issues.push(
        issue("R6_PERSONAL_RESOURCE_BOUNDARY", module.id, path, "監修済みモジュールの中に PersonalResource が混ざっています。"),
      );
    }
  }
  return issues;
}
