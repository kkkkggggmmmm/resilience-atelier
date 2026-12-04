/**
 * 本番ビルド成果物（v2/dist/）の自動監査スクリプト（npm run verify:dist）。
 * spec/SPEC-architecture-and-roadmap.md 第 8 節:
 * - ソースマップ（.map）が 0 件であること
 * - 全 JS チャンクが 500 kB 未満であること（Vite チャンク分割の維持）
 * - sw.js と manifest.webmanifest が存在し、PRECACHE_URLS に列挙された全ファイルが実在すること
 * - 機密 API キー文字列や禁止旧配色（#1d5244 / #f6f3eb）が成果物へ混入していないこと
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type DistAuditRule = "MISSING_REQUIRED_FILE" | "NO_SOURCEMAP" | "CHUNK_SIZE_LIMIT" | "PRECACHE_INTEGRITY" | "NO_SECRET_OR_LEGACY_COLOR";

export interface DistAuditIssue {
  readonly rule: DistAuditRule;
  readonly target: string;
  readonly message: string;
}

export interface DistAuditReport {
  readonly totalFiles: number;
  readonly jsChunkCount: number;
  readonly largestJsBytes: number;
  readonly precacheCount: number;
  readonly issues: readonly DistAuditIssue[];
}

export const MAX_JS_CHUNK_BYTES = 500_000;

const SECRET_AND_LEGACY_PATTERNS: readonly { readonly label: string; readonly regex: RegExp }[] = [
  { label: "OpenAI-like key", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}\b/u },
  { label: "Google API key", regex: /\bAIza[0-9A-Za-z_-]{30,}\b/u },
  { label: "Supabase service role", regex: /SUPABASE_SERVICE_ROLE/u },
  { label: "Legacy pine-green hex", regex: /#1d5244/iu },
  { label: "Legacy cream hex", regex: /#f6f3eb/iu },
];

function walkFiles(rootDir: string, currentDir = rootDir): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(rootDir, full));
    } else if (entry.isFile()) {
      out.push(path.relative(rootDir, full).split(path.sep).join("/"));
    }
  }
  return out.sort();
}

export function verifyDistDirectory(distDir: string): DistAuditReport {
  const issues: DistAuditIssue[] = [];
  if (!existsSync(distDir)) {
    return {
      totalFiles: 0,
      jsChunkCount: 0,
      largestJsBytes: 0,
      precacheCount: 0,
      issues: [{ rule: "MISSING_REQUIRED_FILE", target: distDir, message: "dist ディレクトリが存在しません。先に npm run build を実行してください。" }],
    };
  }

  for (const required of ["index.html", "manifest.webmanifest", "sw.js"]) {
    if (!existsSync(path.join(distDir, required))) {
      issues.push({ rule: "MISSING_REQUIRED_FILE", target: required, message: `必須ファイル ${required} がありません。` });
    }
  }

  const files = walkFiles(distDir);
  let jsChunkCount = 0;
  let largestJsBytes = 0;

  for (const rel of files) {
    const fullPath = path.join(distDir, rel);
    const size = statSync(fullPath).size;

    if (rel.endsWith(".map")) {
      issues.push({ rule: "NO_SOURCEMAP", target: rel, message: "本番ビルドにソースマップ（.map）が含まれています。" });
      continue;
    }

    if (rel.endsWith(".js") && rel !== "sw.js") {
      jsChunkCount += 1;
      if (size > largestJsBytes) {
        largestJsBytes = size;
      }
      if (size >= MAX_JS_CHUNK_BYTES) {
        issues.push({
          rule: "CHUNK_SIZE_LIMIT",
          target: rel,
          message: `JS チャンクが上限（${String(MAX_JS_CHUNK_BYTES)} B）以上です（実測 ${String(size)} B）。`,
        });
      }
    }

    if (/\.(?:html|js|css|webmanifest|svg|json)$/u.test(rel)) {
      const text = readFileSync(fullPath, "utf8");
      for (const check of SECRET_AND_LEGACY_PATTERNS) {
        if (check.regex.test(text)) {
          issues.push({
            rule: "NO_SECRET_OR_LEGACY_COLOR",
            target: rel,
            message: `禁止パターン（${check.label}）が検出されました。`,
          });
        }
      }
    }
  }

  let precacheCount = 0;
  const swPath = path.join(distDir, "sw.js");
  if (existsSync(swPath)) {
    const swText = readFileSync(swPath, "utf8");
    const match = /PRECACHE_URLS\s*=\s*(\[[\s\S]*?\]);/u.exec(swText);
    if (match?.[1] === undefined) {
      issues.push({ rule: "PRECACHE_INTEGRITY", target: "sw.js", message: "sw.js に PRECACHE_URLS が見つかりません。" });
    } else {
      try {
        const urls = JSON.parse(match[1]) as unknown;
        if (!Array.isArray(urls) || urls.length === 0) {
          issues.push({ rule: "PRECACHE_INTEGRITY", target: "sw.js", message: "PRECACHE_URLS が空配列です。" });
        } else {
          precacheCount = urls.length;
          for (const entry of urls) {
            if (typeof entry !== "string") {
              issues.push({ rule: "PRECACHE_INTEGRITY", target: "sw.js", message: "PRECACHE_URLS に文字列以外が含まれています。" });
              continue;
            }
            if (entry === "./") {
              continue;
            }
            const cleanRel = entry.replace(/^\.\//u, "");
            if (!existsSync(path.join(distDir, cleanRel))) {
              issues.push({
                rule: "PRECACHE_INTEGRITY",
                target: entry,
                message: `sw.js のプリキャッシュ対象「${entry}」が dist 内に存在しません。`,
              });
            }
          }
        }
      } catch {
        issues.push({ rule: "PRECACHE_INTEGRITY", target: "sw.js", message: "PRECACHE_URLS を JSON として解析できません。" });
      }
    }
  }

  return {
    totalFiles: files.length,
    jsChunkCount,
    largestJsBytes,
    precacheCount,
    issues,
  };
}

const isMain = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const distDir = fileURLToPath(new URL("../dist", import.meta.url));
  const report = verifyDistDirectory(distDir);
  console.log("verify:dist — v2/dist");
  console.log(`  静的ファイル      ${String(report.totalFiles)} 件`);
  console.log(`  JS チャンク       ${String(report.jsChunkCount)} 本（最大 ${(report.largestJsBytes / 1024).toFixed(1)} kB）`);
  console.log(`  SW プリキャッシュ ${String(report.precacheCount)} 件`);
  if (report.issues.length > 0) {
    console.error(`違反 ${String(report.issues.length)} 件:`);
    for (const item of report.issues) {
      console.error(`  [${item.rule}] ${item.target}: ${item.message}`);
    }
    process.exit(1);
  }
  console.log("違反 0 件。ソースマップ非同梱・500 kB 未満チャンク分割・SW プリキャッシュ整合・機密/旧配色非混入を確認しました。");
}
