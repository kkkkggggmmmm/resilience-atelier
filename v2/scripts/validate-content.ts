/**
 * npm run validate:content
 *
 * 医療者版の内容（v2/data/clinician/ の症例・根拠台帳・動的図解）を、共通オントロジー（v2/data/shared/）と照らして
 * 形 → ルール C1〜C10 → 網羅の順にまとめて検査する（spec/SPEC-clinician-formulation-os.md 第 3・6.4・6.5 節）。
 * - 問題がなければ、何を何件検査したかと、症例ごとの医学レビュー・読者観察の状態を表示して終了コード 0。
 * - 1 件でもあれば、標準エラー出力に「ルール名・対象・項目」を 1 行ずつ並べて終了コード 1。
 * - 使い方の誤り（知らないオプションなど）は終了コード 2。
 *
 *   node scripts/validate-content.ts [--data-dir <フォルダ>] [--shared-dir <フォルダ>]
 *     --data-dir   cases/・evidence/sources.json・animations/animations.json を持つフォルダ（既定: v2/data/clinician）
 *     --shared-dir modules.json・sister-apps.json を持つフォルダ（既定: v2/data/shared）
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkContent, type ContentSources, type ContentSummary } from "../src/clinician/model/contentCheck.ts";
import { CONTENT_RULES, contentIssue, type ContentIssue, type ContentRuleId } from "../src/clinician/model/contentIssues.ts";

const DEFAULT_DATA_DIR = fileURLToPath(new URL("../data/clinician/", import.meta.url));
const DEFAULT_SHARED_DIR = fileURLToPath(new URL("../data/shared/", import.meta.url));
const USAGE = [
  "使い方: node scripts/validate-content.ts [--data-dir <フォルダ>] [--shared-dir <フォルダ>]",
  "  --data-dir    検査するフォルダ（既定: v2/data/clinician）。cases/*.json・evidence/sources.json・animations/animations.json を読みます。",
  "  --shared-dir  介入マップの参照先（既定: v2/data/shared）。modules.json・sister-apps.json を読みます。",
  "  --help        この説明を表示します。",
].join("\n");

type Options =
  | { readonly kind: "run"; readonly dataDir: string; readonly sharedDir: string }
  | { readonly kind: "help" }
  | { readonly kind: "error"; readonly message: string };

function parseArgs(args: readonly string[]): Options {
  const rest = [...args];
  let dataDir = DEFAULT_DATA_DIR;
  let sharedDir = DEFAULT_SHARED_DIR;
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === "--help" || arg === "-h") {
      return { kind: "help" };
    }
    if (arg !== "--data-dir" && arg !== "--shared-dir") {
      return { kind: "error", message: `知らないオプションです: ${String(arg)}` };
    }
    const value = rest.shift();
    if (value === undefined || value.startsWith("-")) {
      return { kind: "error", message: `${arg} の後に、フォルダを指定してください。` };
    }
    if (arg === "--data-dir") {
      dataDir = resolve(value);
    } else {
      sharedDir = resolve(value);
    }
  }
  return { kind: "run", dataDir, sharedDir };
}

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** ファイルを読む。読めない・JSON として壊れているファイルがあれば、その問題だけを返す（先に直してもらうため）。 */
function readSources(dataDir: string, sharedDir: string): { readonly sources: ContentSources } | { readonly issues: ContentIssue[] } {
  const issues: ContentIssue[] = [];
  const read = (dir: string, name: string): unknown => {
    let text: string;
    try {
      text = readFileSync(join(dir, name), "utf8");
    } catch (error: unknown) {
      issues.push(contentIssue("SCHEMA", name, "", `ファイルを読めません（${describeError(error)}）。`));
      return undefined;
    }
    try {
      return JSON.parse(text);
    } catch (error: unknown) {
      issues.push(contentIssue("SCHEMA", name, "", `JSON として読めません（${describeError(error)}）。`));
      return undefined;
    }
  };
  let caseFiles: string[] = [];
  try {
    caseFiles = readdirSync(join(dataDir, "cases"))
      .filter((name) => name.endsWith(".json"))
      .sort();
  } catch (error: unknown) {
    issues.push(contentIssue("SCHEMA", "cases", "", `症例のフォルダを読めません（${describeError(error)}）。`));
  }
  const sources: ContentSources = {
    cases: caseFiles.map((fileName) => ({ fileName, raw: read(join(dataDir, "cases"), fileName) })),
    sources: read(join(dataDir, "evidence"), "sources.json"),
    animations: read(join(dataDir, "animations"), "animations.json"),
    modules: read(sharedDir, "modules.json"),
    sisterApps: read(sharedDir, "sister-apps.json"),
  };
  return issues.length > 0 ? { issues } : { sources };
}

const REVIEW_LABELS = { NOT_RUN: "未実施", IN_REVIEW: "確認中", APPROVED: "承認済み", OBSERVED: "観察済み" } as const;

function formatSummary(label: string, summary: ContentSummary): string {
  const caseLines = summary.cases.map(
    (found) =>
      `  ${found.id} ${found.batch}  事実 ${String(found.facts)}・レンズ ${String(found.lenses)}・論点 ${String(found.topics)}  ${found.workingTitle}`,
  );
  const notRunMedical = summary.cases.filter((found) => found.medicalReview === "NOT_RUN").length;
  const notRunReader = summary.cases.filter((found) => found.readerCheck === "NOT_RUN").length;
  return [
    `validate:content — ${label}`,
    `  症例            ${String(summary.cases.length)} 件（必須: ${summary.requiredCaseIds.join("・")}）`,
    ...caseLines,
    `  根拠台帳        ${String(summary.sources)} 件`,
    `  動的図解        ${String(summary.animations)} 本`,
    "お知らせ（違反ではありません。技術の検査とは別に、人が行う工程の状態です）:",
    ...summary.cases.map(
      (found) => `  - ${found.id}: 医学レビュー ${REVIEW_LABELS[found.medicalReview]}（${found.medicalReview}）・読者観察 ${REVIEW_LABELS[found.readerCheck]}（${found.readerCheck}）`,
    ),
    `  - 医学レビュー未実施 ${String(notRunMedical)}/${String(summary.cases.length)} 症例・読者観察未実施 ${String(notRunReader)}/${String(summary.cases.length)} 症例`,
  ].join("\n");
}

function reportIssues(issues: readonly ContentIssue[]): void {
  const lines = issues.map(
    (found) => `✗ ${found.rule}  ${found.target}  ${found.path === "" ? "(全体)" : found.path}\n    ${found.message}`,
  );
  const counts = new Map<ContentRuleId, number>();
  for (const found of issues) {
    counts.set(found.rule, (counts.get(found.rule) ?? 0) + 1);
  }
  const breakdown = [...counts].map(([rule, count]) => `${rule} ${String(count)}`).join("・");
  const legend = [...counts.keys()].map((rule) => `  ${rule}: ${CONTENT_RULES[rule]}`);
  console.error([...lines, "", `違反 ${String(issues.length)} 件（${breakdown}）。`, "ルールの説明:", ...legend].join("\n"));
}

function main(args: readonly string[]): number {
  const options = parseArgs(args);
  if (options.kind === "help") {
    console.log(USAGE);
    return 0;
  }
  if (options.kind === "error") {
    console.error(`${options.message}\n${USAGE}`);
    return 2;
  }
  const loaded = readSources(options.dataDir, options.sharedDir);
  if ("issues" in loaded) {
    reportIssues(loaded.issues);
    return 1;
  }
  const { issues, summary } = checkContent(loaded.sources);
  const label = relative(process.cwd(), options.dataDir);
  console.log(formatSummary(label === "" ? "." : label, summary));
  if (issues.length > 0) {
    reportIssues(issues);
    return 1;
  }
  console.log("違反 0 件。形・ルール C1〜C10・網羅の検査をすべて通過しました（医学レビューと読者観察は、この検査では判定しません）。");
  return 0;
}

process.exitCode = main(process.argv.slice(2));
