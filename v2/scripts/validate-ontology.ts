/**
 * npm run validate:ontology
 *
 * v2/data/shared/ の 3 つのデータファイル（modules.json・sister-apps.json・forbidden-phrases.json）を、
 * 形 → 6 ルール → 網羅の順にまとめて検査する（spec/SPEC-shared-ontology.md 第 6.2〜6.3 節）。
 * - 問題がなければ、何を何件検査したかを表示して終了コード 0。
 * - 1 件でもあれば、標準エラー出力に「ルール名・対象 ID・項目」を 1 行ずつ並べて終了コード 1。
 * - 使い方の誤り（知らないオプションなど）は終了コード 2。
 *
 *   node scripts/validate-ontology.ts [--data-dir <フォルダ>]
 */
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { issue, ONTOLOGY_RULES, type OntologyIssue, type OntologyRuleId } from "../src/shared/issues.ts";
import { checkOntology, type OntologySources, type OntologySummary } from "../src/shared/ontologyCheck.ts";

const DATA_FILES = {
  modules: "modules.json",
  sisterApps: "sister-apps.json",
  forbiddenPhrases: "forbidden-phrases.json",
} as const;
const DEFAULT_DATA_DIR = fileURLToPath(new URL("../data/shared/", import.meta.url));
const USAGE = [
  "使い方: node scripts/validate-ontology.ts [--data-dir <フォルダ>]",
  "  --data-dir  検査するフォルダ（既定: v2/data/shared）。modules.json・sister-apps.json・forbidden-phrases.json を読みます。",
  "  --help      この説明を表示します。",
].join("\n");

type Options = { readonly kind: "run"; readonly dataDir: string } | { readonly kind: "help" } | { readonly kind: "error"; readonly message: string };

function parseArgs(args: readonly string[]): Options {
  const rest = [...args];
  let dataDir = DEFAULT_DATA_DIR;
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === "--help" || arg === "-h") {
      return { kind: "help" };
    }
    if (arg !== "--data-dir") {
      return { kind: "error", message: `知らないオプションです: ${String(arg)}` };
    }
    const value = rest.shift();
    if (value === undefined || value.startsWith("-")) {
      return { kind: "error", message: "--data-dir の後に、検査するフォルダを指定してください。" };
    }
    dataDir = resolve(value);
  }
  return { kind: "run", dataDir };
}

const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** 3 つのファイルを読む。読めない・JSON として壊れているファイルがあれば、その問題だけを返す（先に直してもらうため）。 */
function readSources(dataDir: string): { readonly sources: OntologySources } | { readonly issues: OntologyIssue[] } {
  const issues: OntologyIssue[] = [];
  const read = (name: string): unknown => {
    let text: string;
    try {
      text = readFileSync(join(dataDir, name), "utf8");
    } catch (error: unknown) {
      issues.push(issue("SCHEMA", name, "", `ファイルを読めません（${describeError(error)}）。`));
      return undefined;
    }
    try {
      return JSON.parse(text);
    } catch (error: unknown) {
      issues.push(issue("SCHEMA", name, "", `JSON として読めません（${describeError(error)}）。`));
      return undefined;
    }
  };
  const sources: OntologySources = {
    modules: read(DATA_FILES.modules),
    sisterApps: read(DATA_FILES.sisterApps),
    forbiddenPhrases: read(DATA_FILES.forbiddenPhrases),
  };
  return issues.length > 0 ? { issues } : { sources };
}

const ratio = (count: { covered: number; total: number }): string => `${String(count.covered)}/${String(count.total)}`;

function formatSummary(dataDirLabel: string, summary: OntologySummary): string {
  const { tiers } = summary;
  return [
    `validate:ontology — ${dataDirLabel}`,
    `  モジュール      ${String(summary.modules)} 件（TIER_1 ${String(tiers.TIER_1_SELF_SKILL)}・TIER_2 ${String(tiers.TIER_2_CONDITIONAL_SKILL)}・TIER_3 ${String(tiers.TIER_3_CONSULT_SAFETY_ONLY)}）`,
    `  当事者の棚      ${ratio(summary.shelves)}`,
    `  生活テーマ      ${ratio(summary.themes)}`,
    `  現行カード      ${ratio(summary.cards)}`,
    `  現行教材        ${ratio(summary.materials)}`,
    `  姉妹アプリ      ${String(summary.sisterApps)} 件（固定テーマ ${String(summary.topics)} 件）`,
    `  禁止表現辞書    ${String(summary.phrases)} 項目・${String(summary.categories)} 分類`,
    "  症例の介入マップ  validate:content で検査します（ルール 5 の症例側。v2/data/clinician/cases）",
    "お知らせ（違反ではありません）:",
    `  - 医学レビュー未実施（NOT_RUN）: ${String(summary.medicalReviewNotRun)}/${String(summary.modules)} モジュール`,
    `  - 読者確認未実施（NOT_RUN）: ${String(summary.readerCheckNotRun)}/${String(summary.modules)} モジュール`,
    `  - 根拠台帳の ID（sourceIds）が空: ${String(summary.emptySourceIds)}/${String(summary.modules)} モジュール`,
  ].join("\n");
}

function reportIssues(issues: readonly OntologyIssue[]): void {
  const lines = issues.map(
    (found) => `✗ ${found.rule}  ${found.target}  ${found.path === "" ? "(ファイル全体)" : found.path}\n    ${found.message}`,
  );
  const counts = new Map<OntologyRuleId, number>();
  for (const found of issues) {
    counts.set(found.rule, (counts.get(found.rule) ?? 0) + 1);
  }
  const breakdown = [...counts].map(([rule, count]) => `${rule} ${String(count)}`).join("・");
  const legend = [...counts.keys()].map((rule) => `  ${rule}: ${ONTOLOGY_RULES[rule]}`);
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
  const loaded = readSources(options.dataDir);
  if ("issues" in loaded) {
    reportIssues(loaded.issues);
    return 1;
  }
  const { issues, summary } = checkOntology(loaded.sources);
  const label = relative(process.cwd(), options.dataDir);
  console.log(formatSummary(label === "" ? "." : label, summary));
  if (issues.length > 0) {
    reportIssues(issues);
    return 1;
  }
  console.log("違反 0 件。形・ルール 1〜6・網羅の検査をすべて通過しました（ルール 5 の症例側は validate:content で検査します）。");
  return 0;
}

process.exitCode = main(process.argv.slice(2));
