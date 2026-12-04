/**
 * validate:patient — v2/data/patient/ の自動検査 CLI（spec/SPEC-patient-skill-studio.md 第 7.4 節）。
 * - 終了コード: 0 違反なし／1 違反あり／2 引数・読み込みエラー。
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkPatientBundle } from "../src/patient/model/patientCheck.ts";
import type { PatientMediaCatalog, PatientMixAndRephraseSeed, PatientToneDictionary } from "../src/patient/model/types.ts";
import { compileDictionary } from "../src/shared/forbiddenPhrases.ts";
import { parseForbiddenPhraseFile, parseModuleFile } from "../src/shared/parse.ts";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log("使い方: npm run validate:patient");
  console.log("  v2/data/patient/ の TIER_3 隔離・4 メディア代替・禁止コピー・危機語自己検査（P1〜P6）を実行します。");
  process.exit(0);
}
if (args.length > 0) {
  console.error(`不明な引数です: ${args.join(" ")}`);
  process.exit(2);
}

function readJson(relativeUrl: string): unknown {
  const path = fileURLToPath(new URL(relativeUrl, import.meta.url));
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

try {
  const modulesParsed = parseModuleFile(readJson("../data/shared/modules.json"));
  const phrasesParsed = parseForbiddenPhraseFile(readJson("../data/shared/forbidden-phrases.json"));
  if (modulesParsed.issues.length > 0 || phrasesParsed.issues.length > 0) {
    console.error("共通オントロジーの読み込みに問題があります。先に npm run validate:ontology を確認してください。");
    process.exit(1);
  }

  const compiled = compileDictionary(phrasesParsed.value);
  if (!compiled.ok) {
    console.error("禁止表現辞書のコンパイルに失敗しました。");
    process.exit(1);
  }
  const dictionary = compiled.value;
  const mediaCatalog = readJson("../data/patient/media/profiles.json") as PatientMediaCatalog;
  const tones = readJson("../data/patient/tones/tones.json") as PatientToneDictionary;
  const scenarios = readJson("../data/patient/mix/scenarios.json") as PatientMixAndRephraseSeed;

  const report = checkPatientBundle({
    modules: modulesParsed.value.modules,
    dictionary,
    mediaCatalog,
    tones,
    scenarios,
  });

  console.log("validate:patient — data/patient");
  console.log(`  モジュールメディア  ${String(report.profileCount)} 件（TIER_3 隔離 ${String(report.tier3IsolatedCount)} 件）`);
  console.log(`  当事者仕組み図解    ${String(report.animationCount)} 本（全件静止ステップ代替あり）`);
  console.log(`  条件ミックス条件    ${String(report.conditionCount)} 件（採点なし・TIER_3 排除）`);
  console.log("お知らせ（違反ではありません。技術の検査とは別に、人が行う工程の状態です）:");
  console.log(`  - 医学レビュー未実施（NOT_RUN）: ${String(report.notRunMedicalCount)}/${String(report.profileCount)} プロファイル`);
  console.log(`  - 状態別読者観察未実施（NOT_RUN）: ${String(report.notRunReaderCount)}/${String(report.profileCount)} プロファイル`);

  if (report.issues.length > 0) {
    console.error(`違反 ${String(report.issues.length)} 件:`);
    for (const item of report.issues) {
      console.error(`  [${item.rule}] ${item.target} (${item.path}): ${item.message}`);
    }
    process.exit(1);
  }

  console.log("違反 0 件。ルール P1〜P6（TIER_3 隔離・4 媒体代替・禁止コピー・危機語自己検査・境界）をすべて通過しました。");
} catch (error: unknown) {
  console.error("validate:patient の実行中に読み込みエラーが発生しました:", error);
  process.exit(2);
}
