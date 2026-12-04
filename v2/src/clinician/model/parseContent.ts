/**
 * v2/data/clinician/ の JSON（症例・根拠台帳・動的図解）を、型の付いたデータへ読み込む（形のチェック）。
 * 例外は投げず、問題を ContentIssue として返す。意味のルールは contentCheck.ts が受け持つ。
 */
import { parseWith, type SchemaIssue } from "../../shared/schema.ts";
import {
  animationFileSchema,
  caseSchema,
  sourceFileSchema,
  type AnimationFile,
  type EvidenceSourceFile,
  type SyntheticCase,
} from "./caseTypes.ts";
import { contentIssue, type ContentIssue } from "./contentIssues.ts";
import type { InterventionMapRow } from "./types.ts";

export interface ParsedContent<T> {
  /** 形の問題が 1 つもなければ、読み込んだ値 */
  readonly value: T | undefined;
  readonly issues: readonly ContentIssue[];
}

/** レンズの必須 5 項目に当たる場所。形の問題でも、C1（必須 5 項目）として報告する。 */
const LENS_REQUIRED_PATH =
  /^lenses\[\d+\]\.(?:summary|evidenceLevel|sourceIds|groundedFactIds|falsificationCheck|nextQuestion|doNotOverclaim)(?:\[|$)/u;

const toContentIssues = (target: string, issues: readonly SchemaIssue[]): ContentIssue[] =>
  issues.map((found) =>
    contentIssue(LENS_REQUIRED_PATH.test(found.path) ? "C1_LENS_REQUIRED_FIVE" : "SCHEMA", target, found.path, found.message),
  );

/** 同じ ID が 2 回以上出てこないかを確かめる。 */
function duplicateIds(target: string, path: string, ids: readonly string[]): ContentIssue[] {
  const seen = new Set<string>();
  const issues: ContentIssue[] = [];
  ids.forEach((id, index) => {
    if (seen.has(id)) {
      issues.push(contentIssue("SCHEMA", target, `${path}[${String(index)}].id`, `ID「${id}」が重複しています。`));
    }
    seen.add(id);
  });
  return issues;
}

const targetOf = (raw: unknown, fallback: string): string => {
  if (typeof raw === "object" && raw !== null && "id" in raw) {
    const id: unknown = raw.id;
    if (typeof id === "string" && id !== "") {
      return id;
    }
  }
  return fallback;
};

/** 症例 1 件（data/clinician/cases/C-0N.json）を読む。fileName はファイル名と ID の食い違いを見つけるために使う。 */
export function parseCaseFile(raw: unknown, fileName: string): ParsedContent<SyntheticCase> {
  const target = targetOf(raw, fileName);
  const parsed = parseWith(caseSchema, raw);
  const issues = toContentIssues(target, parsed.issues);
  const value = parsed.value;
  if (value === undefined) {
    return { value: undefined, issues };
  }
  if (fileName !== `${value.id}.json`) {
    issues.push(contentIssue("SCHEMA", target, "id", `ファイル名（${fileName}）と症例 ID（${value.id}）が一致しません。`));
  }
  issues.push(
    ...duplicateIds(target, "facts", value.facts.map((fact) => fact.id)),
    ...duplicateIds(target, "lenses", value.lenses.map((lens) => lens.id)),
    ...duplicateIds(target, "conference.topics", value.conference.topics.map((topic) => topic.id)),
    ...duplicateIds(target, "selfCheck.ruleOutOptions", value.selfCheck.ruleOutOptions.map((option) => option.id)),
  );
  return { value: issues.length > 0 ? undefined : value, issues };
}

/** 根拠台帳（data/clinician/evidence/sources.json）を読む。 */
export function parseSourceFile(raw: unknown): ParsedContent<EvidenceSourceFile> {
  const target = "sources.json";
  const parsed = parseWith(sourceFileSchema, raw);
  const issues = toContentIssues(target, parsed.issues);
  if (parsed.value !== undefined) {
    issues.push(...duplicateIds(target, "sources", parsed.value.sources.map((source) => source.id)));
  }
  return { value: issues.length > 0 ? undefined : parsed.value, issues };
}

/** 動的図解の定義（data/clinician/animations/animations.json）を読む。 */
export function parseAnimationFile(raw: unknown): ParsedContent<AnimationFile> {
  const target = "animations.json";
  const parsed = parseWith(animationFileSchema, raw);
  const issues = toContentIssues(target, parsed.issues);
  if (parsed.value !== undefined) {
    issues.push(...duplicateIds(target, "animations", parsed.value.animations.map((animation) => animation.id)));
  }
  return { value: issues.length > 0 ? undefined : parsed.value, issues };
}

/** 症例の介入マップを、共通オントロジーの検査（ルール 5）が読む形（caseId 付きの行）にする。 */
export const interventionRowsOf = (syntheticCase: SyntheticCase): InterventionMapRow[] =>
  syntheticCase.interventionMap.map((row) => ({ caseId: syntheticCase.id, ...row }));
