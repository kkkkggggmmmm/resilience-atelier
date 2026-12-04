/**
 * 外部（AI プロキシ）へ送る内容を組み立てる唯一の入口。
 * spec/SPEC-architecture-and-roadmap.md 第 2 節: 当事者版から送れるのは「明示確認済みの 1 文＋モジュール ID」だけ、
 * 医療者版から送れるのは「完全合成症例 ID＋論点」だけ。PersonalResource や保存データは、どこに紛れていても送らない（ルール 6）。
 */
import { SYNTHETIC_CASE_IDS, type SyntheticCaseId } from "../clinician/model/types.ts";
import { isBlank, isRecord } from "./guards.ts";
import { issue, type OntologyIssue } from "./issues.ts";
import { err, ok, type Result } from "./result.ts";
import { countCharacters } from "./text.ts";
import { findPersonalResourceMarkers, MODULE_ID_PATTERN } from "./validators.ts";

/** 当事者が送信前に確認した 1 文の上限（字数）。 */
export const MAX_CONFIRMED_SENTENCE_LENGTH = 200;
/** 医療者版の論点の上限（字数）。 */
export const MAX_TOPIC_LENGTH = 120;

export type ExternalPayload =
  | Readonly<{ kind: "patient_rephrase"; moduleId: string; confirmedSentence: string }>
  | Readonly<{ kind: "clinician_conference"; caseId: SyntheticCaseId; topic: string }>;

const TARGET = "external-payload";
const ALLOWED_KEYS = {
  patient_rephrase: ["kind", "moduleId", "confirmedSentence"],
  clinician_conference: ["kind", "caseId", "topic"],
} as const;

const isOneLine = (value: unknown, max: number): value is string =>
  typeof value === "string" && !isBlank(value) && countCharacters(value) <= max && !/[\r\n]/u.test(value);

const isCaseId = (value: unknown): value is SyntheticCaseId => (SYNTHETIC_CASE_IDS as readonly unknown[]).includes(value);

/**
 * 外部送信用の内容を作る。許可された項目だけを写し取り、PersonalResource の混入・余計な項目・形の誤りがあれば失敗を返す。
 */
export function buildExternalPayload(request: unknown): Result<ExternalPayload, OntologyIssue[]> {
  const issues: OntologyIssue[] = findPersonalResourceMarkers(request).map((path) =>
    issue("R6_PERSONAL_RESOURCE_BOUNDARY", TARGET, path, "PersonalResource は外部へ送れません。"),
  );
  if (!isRecord(request)) {
    return err([...issues, issue("SCHEMA", TARGET, "", "送信内容はオブジェクトでなければなりません。")]);
  }
  const kind = request.kind;
  if (kind !== "patient_rephrase" && kind !== "clinician_conference") {
    return err([...issues, issue("SCHEMA", TARGET, "kind", `送信の種類「${String(kind)}」は許可されていません。`)]);
  }
  const allowed: readonly string[] = ALLOWED_KEYS[kind];
  for (const key of Object.keys(request)) {
    if (!allowed.includes(key)) {
      issues.push(
        issue(
          "R6_PERSONAL_RESOURCE_BOUNDARY",
          TARGET,
          key,
          `外部送信に許可されていない項目「${key}」があります（送れるのは ${allowed.join("・")} だけ）。`,
        ),
      );
    }
  }

  if (kind === "patient_rephrase") {
    const { moduleId, confirmedSentence } = request;
    if (typeof moduleId !== "string" || !MODULE_ID_PATTERN.test(moduleId)) {
      issues.push(issue("SCHEMA", TARGET, "moduleId", "moduleId は登録済みモジュールの ID（例: mod-pause-reply）です。"));
    }
    if (!isOneLine(confirmedSentence, MAX_CONFIRMED_SENTENCE_LENGTH)) {
      issues.push(
        issue(
          "SCHEMA",
          TARGET,
          "confirmedSentence",
          `送れるのは確認済みの 1 文（${String(MAX_CONFIRMED_SENTENCE_LENGTH)} 字以内・改行なし）だけです。`,
        ),
      );
    }
    if (issues.length > 0 || typeof moduleId !== "string" || typeof confirmedSentence !== "string") {
      return err(issues);
    }
    return ok(Object.freeze({ kind, moduleId, confirmedSentence }));
  }

  const { caseId, topic } = request;
  if (!isCaseId(caseId)) {
    issues.push(issue("SCHEMA", TARGET, "caseId", "caseId は完全合成症例の ID（C-01〜C-10）です。"));
  }
  if (!isOneLine(topic, MAX_TOPIC_LENGTH)) {
    issues.push(issue("SCHEMA", TARGET, "topic", `論点は ${String(MAX_TOPIC_LENGTH)} 字以内・改行なしです。`));
  }
  if (issues.length > 0 || !isCaseId(caseId) || typeof topic !== "string") {
    return err(issues);
  }
  return ok(Object.freeze({ kind, caseId, topic }));
}
