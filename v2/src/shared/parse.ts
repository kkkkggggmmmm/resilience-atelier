/**
 * v2/data/shared/ の JSON を、型の付いたデータへ安全に読み込む（形のチェック）。
 * 必須項目・選択肢・ID の形・知らない項目（綴り間違い）を SCHEMA の問題として返し、例外は投げない。
 * 形が崩れた項目は結果から外す。意味のルール（R1〜R6）は validators.ts が受け持つ。
 */
import { EVIDENCE_LEVELS, FORMULATION_LAYERS } from "../clinician/model/types.ts";
import { FORBIDDEN_CATEGORIES, type ForbiddenPhrase, type ForbiddenPhraseDictionary } from "./forbiddenPhrases.ts";
import { isRecord } from "./guards.ts";
import { issue, type OntologyIssue } from "./issues.ts";
import {
  LEGACY_CARD_IDS,
  LEGACY_LIFE_THEMES,
  LEGACY_MATERIAL_IDS,
  PATIENT_SHELVES,
  RISK_TIERS,
  type ClinicianSpec,
  type ReviewStatus,
  type SelfSkillPatientCopy,
  type SisterAppAudience,
  type SisterAppLink,
  type SisterAppRegistry,
  type SisterAppRegistryEntry,
  type SisterAppTopic,
} from "./ontology.ts";
import { MODULE_ID_PATTERN, type UncheckedModule } from "./validators.ts";

export interface Parsed<T> {
  readonly value: T;
  readonly issues: readonly OntologyIssue[];
}

export interface ModuleFile {
  readonly version: string;
  readonly modules: readonly UncheckedModule[];
}

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/u;
const KEBAB_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const AUDIENCES: readonly SisterAppAudience[] = ["clinician", "patient", "both"];
const MEDICAL_REVIEW: readonly ReviewStatus["medicalReview"][] = ["NOT_RUN", "IN_REVIEW", "APPROVED"];
const READER_CHECK: readonly ReviewStatus["readerCheck"][] = ["NOT_RUN", "OBSERVED"];

const isOneOf = <T extends string>(allowed: readonly T[], value: unknown): value is T =>
  (allowed as readonly unknown[]).includes(value);

/** 1 件の読み取りで見つけた形の問題を、同じ対象（target）として記録する。 */
interface Reader {
  readonly target: string;
  report(path: string, message: string): void;
}

const readerFor = (target: string, issues: OntologyIssue[]): Reader => ({
  target,
  report: (path, message) => {
    issues.push(issue("SCHEMA", target, path, message));
  },
});

const join = (prefix: string, key: string): string => (prefix === "" ? key : `${prefix}.${key}`);

function checkKeys(reader: Reader, value: Record<string, unknown>, allowed: readonly string[], prefix: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      reader.report(join(prefix, key), `知らない項目「${key}」があります（綴りを確かめてください）。`);
    }
  }
}

function readString(
  reader: Reader,
  value: Record<string, unknown>,
  key: string,
  prefix: string,
  options: { optional?: boolean; allowBlank?: boolean } = {},
): string | undefined {
  const field = value[key];
  const path = join(prefix, key);
  if (field === undefined) {
    if (options.optional !== true) {
      reader.report(path, `${key} が必要です。`);
    }
    return undefined;
  }
  if (typeof field !== "string") {
    reader.report(path, `${key} は文字列です${options.optional === true ? "（使わないときは項目ごと書かない）" : ""}。`);
    return undefined;
  }
  if (options.allowBlank !== true && field.trim() === "") {
    reader.report(path, `${key} が空です。`);
    return undefined;
  }
  return field;
}

function readOneOf<T extends string>(
  reader: Reader,
  value: Record<string, unknown>,
  key: string,
  prefix: string,
  allowed: readonly T[],
): T | undefined {
  const field = value[key];
  if (!isOneOf(allowed, field)) {
    const shown = field === undefined ? "なし" : JSON.stringify(field);
    reader.report(join(prefix, key), `${key} は ${allowed.join("・")} のどれかです（いまの値: ${shown}）。`);
    return undefined;
  }
  return field;
}

function readStringList(
  reader: Reader,
  value: Record<string, unknown>,
  key: string,
  prefix: string,
  options: { nonEmpty?: boolean; optional?: boolean } = {},
): string[] | undefined {
  const field = value[key];
  const path = join(prefix, key);
  if (field === undefined && options.optional === true) {
    return undefined;
  }
  if (!Array.isArray(field)) {
    reader.report(path, `${key} は文字列の配列です。`);
    return undefined;
  }
  if (options.nonEmpty === true && field.length === 0) {
    reader.report(path, `${key} に少なくとも 1 つ必要です。`);
    return undefined;
  }
  const list: string[] = [];
  field.forEach((item: unknown, index) => {
    if (typeof item === "string") {
      list.push(item);
    } else {
      reader.report(`${path}[${String(index)}]`, `${key} の要素は文字列です。`);
    }
  });
  return list.length === field.length ? list : undefined;
}

function readOneOfList<T extends string>(
  reader: Reader,
  value: Record<string, unknown>,
  key: string,
  prefix: string,
  allowed: readonly T[],
  options: { nonEmpty?: boolean; optional?: boolean } = {},
): T[] | undefined {
  const list = readStringList(reader, value, key, prefix, options);
  if (list === undefined) {
    return undefined;
  }
  const accepted = list.filter((item, index) => {
    if (isOneOf(allowed, item)) {
      return true;
    }
    reader.report(`${join(prefix, key)}[${String(index)}]`, `「${item}」は ${key} に使えません（${allowed.join("・")}）。`);
    return false;
  });
  return accepted.length === list.length ? (accepted as T[]) : undefined;
}

function readRecord(reader: Reader, value: Record<string, unknown>, key: string, prefix: string): Record<string, unknown> | undefined {
  const field = value[key];
  if (!isRecord(field)) {
    reader.report(join(prefix, key), `${key} はオブジェクトです。`);
    return undefined;
  }
  return field;
}

function readVersion(reader: Reader, value: Record<string, unknown>, prefix: string): string | undefined {
  const version = readString(reader, value, "version", prefix);
  if (version !== undefined && !VERSION_PATTERN.test(version)) {
    reader.report(join(prefix, "version"), "version は「数字.数字.数字」（例: 0.1.0）の形です。");
    return undefined;
  }
  return version;
}

// ------------------------------------------------------------------ modules.json
const MODULE_KEYS = [
  "id",
  "version",
  "riskTier",
  "patientShelf",
  "legacyThemes",
  "legacyCardIds",
  "legacyMaterialIds",
  "clinicianSpec",
  "patientCopy",
  "sisterApps",
  "reviewStatus",
] as const;
const CLINICIAN_KEYS = ["layers", "disciplines", "evidenceLevel", "sourceIds", "mechanismSummary", "falsificationCheck", "contraindications"];
const COPY_KEYS = ["headline", "metaphor", "whenUseful", "whenNotToUse", "alternatives", "oneLiners", "allowSelfPractice"];
const LINK_KEYS = ["appId", "displayName", "targetAudience", "topicSlug", "launchUrl", "boundaryNotice"];
const REVIEW_KEYS = ["medicalReview", "readerCheck"];

function readClinicianSpec(reader: Reader, raw: Record<string, unknown>): ClinicianSpec | undefined {
  const spec = readRecord(reader, raw, "clinicianSpec", "");
  if (spec === undefined) {
    return undefined;
  }
  const at = "clinicianSpec";
  checkKeys(reader, spec, CLINICIAN_KEYS, at);
  const layers = readOneOfList(reader, spec, "layers", at, FORMULATION_LAYERS, { nonEmpty: true });
  const disciplines = readStringList(reader, spec, "disciplines", at, { nonEmpty: true });
  const evidenceLevel = readOneOf(reader, spec, "evidenceLevel", at, EVIDENCE_LEVELS);
  const sourceIds = readStringList(reader, spec, "sourceIds", at);
  const mechanismSummary = readString(reader, spec, "mechanismSummary", at);
  const falsificationCheck = readString(reader, spec, "falsificationCheck", at);
  const contraindications = readStringList(reader, spec, "contraindications", at);
  if (
    layers === undefined ||
    disciplines === undefined ||
    evidenceLevel === undefined ||
    sourceIds === undefined ||
    mechanismSummary === undefined ||
    falsificationCheck === undefined ||
    contraindications === undefined
  ) {
    return undefined;
  }
  return { layers, disciplines, evidenceLevel, sourceIds, mechanismSummary, falsificationCheck, contraindications };
}

function readPatientCopy(reader: Reader, raw: Record<string, unknown>): SelfSkillPatientCopy | undefined {
  const copy = readRecord(reader, raw, "patientCopy", "");
  if (copy === undefined) {
    return undefined;
  }
  const at = "patientCopy";
  checkKeys(reader, copy, COPY_KEYS, at);
  const headline = readString(reader, copy, "headline", at);
  const metaphor = readString(reader, copy, "metaphor", at, { optional: true });
  const whenUseful = readString(reader, copy, "whenUseful", at);
  // 空かどうかは区分ごとのルール（TIER_2 はルール 2）で確かめるので、ここでは文字列であることだけを見る。
  const whenNotToUse = readString(reader, copy, "whenNotToUse", at, { allowBlank: true });
  const alternatives = readStringList(reader, copy, "alternatives", at);
  const oneLiners = readStringList(reader, copy, "oneLiners", at);
  const allowSelfPractice = copy.allowSelfPractice;
  if (typeof allowSelfPractice !== "boolean") {
    reader.report(join(at, "allowSelfPractice"), "allowSelfPractice は true か false です。");
  }
  if (
    headline === undefined ||
    whenUseful === undefined ||
    whenNotToUse === undefined ||
    alternatives === undefined ||
    oneLiners === undefined ||
    typeof allowSelfPractice !== "boolean" ||
    (copy.metaphor !== undefined && metaphor === undefined)
  ) {
    return undefined;
  }
  return {
    headline,
    ...(metaphor === undefined ? {} : { metaphor }),
    whenUseful,
    whenNotToUse,
    alternatives,
    oneLiners,
    allowSelfPractice,
  };
}

function readSisterAppLinks(reader: Reader, raw: Record<string, unknown>): SisterAppLink[] | undefined {
  const field = raw.sisterApps;
  if (!Array.isArray(field)) {
    reader.report("sisterApps", "sisterApps は配列です（つながる姉妹アプリがなければ []）。");
    return undefined;
  }
  const links: SisterAppLink[] = [];
  field.forEach((item: unknown, index) => {
    const at = `sisterApps[${String(index)}]`;
    if (!isRecord(item)) {
      reader.report(at, "姉妹アプリへのリンクはオブジェクトです。");
      return;
    }
    checkKeys(reader, item, LINK_KEYS, at);
    const appId = readString(reader, item, "appId", at);
    const displayName = readString(reader, item, "displayName", at);
    const targetAudience = readOneOf(reader, item, "targetAudience", at, AUDIENCES);
    // topicSlug の形と boundaryNotice の中身は、ルール 4 で確かめる。
    const topicSlug = readString(reader, item, "topicSlug", at, { allowBlank: true });
    const boundaryNotice = readString(reader, item, "boundaryNotice", at, { allowBlank: true });
    const launchUrl = readString(reader, item, "launchUrl", at, { optional: true });
    if (
      appId !== undefined &&
      displayName !== undefined &&
      targetAudience !== undefined &&
      topicSlug !== undefined &&
      boundaryNotice !== undefined &&
      (item.launchUrl === undefined || launchUrl !== undefined)
    ) {
      links.push({
        appId,
        displayName,
        targetAudience,
        topicSlug,
        ...(launchUrl === undefined ? {} : { launchUrl }),
        boundaryNotice,
      });
    }
  });
  return links.length === field.length ? links : undefined;
}

function readReviewStatus(reader: Reader, raw: Record<string, unknown>): ReviewStatus | undefined {
  const review = readRecord(reader, raw, "reviewStatus", "");
  if (review === undefined) {
    return undefined;
  }
  checkKeys(reader, review, REVIEW_KEYS, "reviewStatus");
  const medicalReview = readOneOf(reader, review, "medicalReview", "reviewStatus", MEDICAL_REVIEW);
  const readerCheck = readOneOf(reader, review, "readerCheck", "reviewStatus", READER_CHECK);
  return medicalReview === undefined || readerCheck === undefined ? undefined : { medicalReview, readerCheck };
}

function readModule(raw: unknown, index: number, issues: OntologyIssue[]): UncheckedModule | undefined {
  const fallback = `modules[${String(index)}]`;
  if (!isRecord(raw)) {
    issues.push(issue("SCHEMA", fallback, "", "モジュールはオブジェクトです。"));
    return undefined;
  }
  const reader = readerFor(typeof raw.id === "string" && raw.id !== "" ? raw.id : fallback, issues);
  const before = issues.length;
  checkKeys(reader, raw, MODULE_KEYS, "");

  const id = readString(reader, raw, "id", "");
  if (id !== undefined && !MODULE_ID_PATTERN.test(id)) {
    reader.report("id", "id は「mod-」で始まる小文字英数字とハイフンの形（例: mod-pause-reply）です。");
  }
  const version = readVersion(reader, raw, "");
  const riskTier = readOneOf(reader, raw, "riskTier", "", RISK_TIERS);
  const patientShelf = readOneOf(reader, raw, "patientShelf", "", PATIENT_SHELVES);
  const legacyThemes = readOneOfList(reader, raw, "legacyThemes", "", LEGACY_LIFE_THEMES, { nonEmpty: true });
  const legacyCardIds = readOneOfList(reader, raw, "legacyCardIds", "", LEGACY_CARD_IDS, { optional: true });
  const legacyMaterialIds = readOneOfList(reader, raw, "legacyMaterialIds", "", LEGACY_MATERIAL_IDS, { optional: true });
  const clinicianSpec = readClinicianSpec(reader, raw);
  const patientCopy = readPatientCopy(reader, raw);
  const sisterApps = readSisterAppLinks(reader, raw);
  const reviewStatus = readReviewStatus(reader, raw);

  if (
    issues.length > before ||
    id === undefined ||
    version === undefined ||
    riskTier === undefined ||
    patientShelf === undefined ||
    legacyThemes === undefined ||
    clinicianSpec === undefined ||
    patientCopy === undefined ||
    sisterApps === undefined ||
    reviewStatus === undefined
  ) {
    return undefined;
  }
  return {
    id,
    version,
    riskTier,
    patientShelf,
    legacyThemes,
    ...(legacyCardIds === undefined ? {} : { legacyCardIds }),
    ...(legacyMaterialIds === undefined ? {} : { legacyMaterialIds }),
    clinicianSpec,
    patientCopy,
    sisterApps,
    reviewStatus,
  };
}

/** modules.json（{ version, description?, modules: [...] }）を読む。 */
export function parseModuleFile(raw: unknown): Parsed<ModuleFile> {
  const issues: OntologyIssue[] = [];
  const file = readerFor("modules.json", issues);
  if (!isRecord(raw)) {
    file.report("", "modules.json は { version, modules } の形のオブジェクトです。");
    return { value: { version: "", modules: [] }, issues };
  }
  checkKeys(file, raw, ["version", "description", "modules"], "");
  const version = readVersion(file, raw, "") ?? "";
  readString(file, raw, "description", "", { optional: true });
  if (!Array.isArray(raw.modules)) {
    file.report("modules", "modules はモジュールの配列です。");
    return { value: { version, modules: [] }, issues };
  }
  const modules = raw.modules.flatMap((item: unknown, index) => {
    const module = readModule(item, index, issues);
    return module === undefined ? [] : [module];
  });
  return { value: { version, modules }, issues };
}

// ------------------------------------------------------------------ sister-apps.json
const APP_KEYS = ["appId", "displayName", "targetAudience", "description", "boundaryNotice", "launchUrl", "topics"];

function readTopics(reader: Reader, raw: Record<string, unknown>): SisterAppTopic[] | undefined {
  const field = raw.topics;
  if (!Array.isArray(field) || field.length === 0) {
    reader.report("topics", "topics に、固定テーマを少なくとも 1 つ登録してください。");
    return undefined;
  }
  const topics: SisterAppTopic[] = [];
  const slugs = new Set<string>();
  field.forEach((item: unknown, index) => {
    const at = `topics[${String(index)}]`;
    if (!isRecord(item)) {
      reader.report(at, "テーマはオブジェクトです。");
      return;
    }
    checkKeys(reader, item, ["topicSlug", "label"], at);
    const topicSlug = readString(reader, item, "topicSlug", at, { allowBlank: true });
    const label = readString(reader, item, "label", at);
    if (topicSlug !== undefined && slugs.has(topicSlug)) {
      reader.report(join(at, "topicSlug"), `テーマ「${topicSlug}」が重複しています。`);
      return;
    }
    if (topicSlug !== undefined && label !== undefined) {
      slugs.add(topicSlug);
      topics.push({ topicSlug, label });
    }
  });
  return topics.length === field.length ? topics : undefined;
}

/** sister-apps.json（{ version, description?, apps: [...] }）を読む。 */
export function parseSisterAppFile(raw: unknown): Parsed<SisterAppRegistry> {
  const issues: OntologyIssue[] = [];
  const file = readerFor("sister-apps.json", issues);
  if (!isRecord(raw)) {
    file.report("", "sister-apps.json は { version, apps } の形のオブジェクトです。");
    return { value: { version: "", apps: [] }, issues };
  }
  checkKeys(file, raw, ["version", "description", "apps"], "");
  const version = readVersion(file, raw, "") ?? "";
  readString(file, raw, "description", "", { optional: true });
  if (!Array.isArray(raw.apps)) {
    file.report("apps", "apps は姉妹アプリの配列です。");
    return { value: { version, apps: [] }, issues };
  }
  const apps: SisterAppRegistryEntry[] = [];
  const appIds = new Set<string>();
  raw.apps.forEach((item: unknown, index) => {
    const fallback = `apps[${String(index)}]`;
    if (!isRecord(item)) {
      issues.push(issue("SCHEMA", fallback, "", "姉妹アプリはオブジェクトです。"));
      return;
    }
    const reader = readerFor(typeof item.appId === "string" && item.appId !== "" ? item.appId : fallback, issues);
    const before = issues.length;
    checkKeys(reader, item, APP_KEYS, "");
    const appId = readString(reader, item, "appId", "");
    if (appId !== undefined && !KEBAB_ID_PATTERN.test(appId)) {
      reader.report("appId", "appId は小文字英数字とハイフンの形です。");
    }
    if (appId !== undefined && appIds.has(appId)) {
      reader.report("appId", `姉妹アプリ「${appId}」が重複しています。`);
    }
    const displayName = readString(reader, item, "displayName", "");
    const targetAudience = readOneOf(reader, item, "targetAudience", "", AUDIENCES);
    const description = readString(reader, item, "description", "");
    const boundaryNotice = readString(reader, item, "boundaryNotice", "", { allowBlank: true });
    const launchUrl = readString(reader, item, "launchUrl", "", { optional: true });
    const topics = readTopics(reader, item);
    if (
      issues.length > before ||
      appId === undefined ||
      displayName === undefined ||
      targetAudience === undefined ||
      description === undefined ||
      boundaryNotice === undefined ||
      topics === undefined
    ) {
      return;
    }
    appIds.add(appId);
    apps.push({
      appId,
      displayName,
      targetAudience,
      description,
      boundaryNotice,
      ...(launchUrl === undefined ? {} : { launchUrl }),
      topics,
    });
  });
  return { value: { version, apps }, issues };
}

// ------------------------------------------------------------------ forbidden-phrases.json
const PHRASE_KEYS = ["id", "category", "pattern", "description", "mustMatch", "mustNotMatch"];

/** forbidden-phrases.json（{ version, description?, phrases: [...] }）を読む。正規表現と例文の自己検査は compileDictionary が行う。 */
export function parseForbiddenPhraseFile(raw: unknown): Parsed<ForbiddenPhraseDictionary> {
  const issues: OntologyIssue[] = [];
  const file = readerFor("forbidden-phrases.json", issues);
  if (!isRecord(raw)) {
    file.report("", "forbidden-phrases.json は { version, phrases } の形のオブジェクトです。");
    return { value: { version: "", phrases: [] }, issues };
  }
  checkKeys(file, raw, ["version", "description", "phrases"], "");
  const version = readVersion(file, raw, "") ?? "";
  readString(file, raw, "description", "", { optional: true });
  if (!Array.isArray(raw.phrases)) {
    file.report("phrases", "phrases は禁止表現の配列です。");
    return { value: { version, phrases: [] }, issues };
  }
  const phrases: ForbiddenPhrase[] = [];
  raw.phrases.forEach((item: unknown, index) => {
    const fallback = `phrases[${String(index)}]`;
    if (!isRecord(item)) {
      issues.push(issue("SCHEMA", fallback, "", "禁止表現はオブジェクトです。"));
      return;
    }
    const reader = readerFor(typeof item.id === "string" && item.id !== "" ? item.id : fallback, issues);
    const before = issues.length;
    checkKeys(reader, item, PHRASE_KEYS, "");
    const id = readString(reader, item, "id", "");
    if (id !== undefined && !KEBAB_ID_PATTERN.test(id)) {
      reader.report("id", "id は小文字英数字とハイフンの形です。");
    }
    const category = readOneOf(reader, item, "category", "", FORBIDDEN_CATEGORIES);
    const pattern = readString(reader, item, "pattern", "");
    const description = readString(reader, item, "description", "");
    const mustMatch = readStringList(reader, item, "mustMatch", "");
    const mustNotMatch = readStringList(reader, item, "mustNotMatch", "");
    if (
      issues.length > before ||
      id === undefined ||
      category === undefined ||
      pattern === undefined ||
      description === undefined ||
      mustMatch === undefined ||
      mustNotMatch === undefined
    ) {
      return;
    }
    phrases.push({ id, category, pattern, description, mustMatch, mustNotMatch });
  });
  return { value: { version, phrases }, issues };
}
