/**
 * レジリエンス・アトリエ v2 製品受入検証ランナー（ローカル非接続・実測証跡用）。
 * - 参照モデル（18 件）と製品実装に対する受入試験を明確に区別する。
 * - 外部添付の正式 42 件台帳（ACCEPTANCE_CASES.json）が存在しない場合は仮 ID を捏造せず
 *   BLOCKED として明示記録し、製品コードに対する自動受入ゲート群（PASS）と
 *   人間・実機・実クラウド承認ゲート（NOT_RUN）を分離して出力する。
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const V2_DIR = fileURLToPath(new URL("..", import.meta.url));
const REPO_ROOT = path.resolve(V2_DIR, "..");
const BASELINE_SHA = "1f51cd1ce422b3d5aafaa3f0a3ac6dc875a5e142";

type GateStatus = "PASS" | "FAIL" | "BLOCKED" | "NOT_RUN";

interface GateRecord {
  readonly id: string;
  readonly status: GateStatus;
  readonly title: string;
  readonly evidence: string;
}

function runCmd(command: string, args: readonly string[], cwd: string): { readonly ok: boolean; readonly output: string } {
  const res = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, CI: "true" },
  });
  const combined = `${res.stdout}${res.stderr}`.trim();
  return { ok: res.status === 0, output: combined };
}

function collectFilesRecursive(dir: string, predicate: (filePath: string) => boolean): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, predicate));
    } else if (entry.isFile() && predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

function findExternalAcceptanceLedger(): string | undefined {
  const candidates = [
    process.env["ACCEPTANCE_CASES_PATH"],
    "/home/antigravity/upload/ACCEPTANCE_CASES.json",
    path.join(REPO_ROOT, "ACCEPTANCE_CASES.json"),
    path.join(V2_DIR, "ACCEPTANCE_CASES.json"),
  ];
  for (const candidate of candidates) {
    if (candidate !== undefined && candidate.trim() !== "" && existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function main(): void {
  const records: GateRecord[] = [];
  const add = (id: string, status: GateStatus, title: string, evidence: string): void => {
    records.push({ id, status, title, evidence });
    console.log(`${status.padEnd(7)} [${id}] ${title} — ${evidence}`);
  };

  // 1. External 42-case formal ledger check (never fabricate IDs!)
  const ledgerPath = findExternalAcceptanceLedger();
  if (ledgerPath === undefined) {
    add(
      "EXT-42",
      "BLOCKED",
      "外部正式受入 42 件台帳（ACCEPTANCE_CASES.json）との 1:1 突合",
      "ACCEPTANCE_CASES.json が作業環境（/home/antigravity/upload/ 等）に未添付のため BLOCKED（仮 ID 捏造なし）",
    );
  } else {
    try {
      const parsed: unknown = JSON.parse(readFileSync(ledgerPath, "utf8"));
      const count = Array.isArray(parsed)
        ? parsed.length
        : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { cases?: unknown }).cases)
          ? (parsed as { cases: unknown[] }).cases.length
          : 0;
      add("EXT-42", "PASS", "外部正式受入台帳ファイル検出", `${ledgerPath}（${String(count)} 件読込）`);
    } catch {
      add("EXT-42", "FAIL", "外部正式受入台帳 JSON 解析", `${ledgerPath} の JSON 構文不正`);
    }
  }

  // 2. W01 Remote Sync Contract, Web Crypto v2 AAD, CAS/Idempotency/Rate-Limit/409/unknown_commit
  const w01 = runCmd(
    "npx",
    ["vitest", "run", "tests/sync/remote-sync-w01.test.ts", "tests/adapters/adapters.test.ts", "tests/patient/store-and-sync.test.ts"],
    V2_DIR,
  );
  add(
    "PA-SYNC-W01",
    w01.ok ? "PASS" : "FAIL",
    "認証/復号鍵分離・RemoteSync契約・v2 AAD・BIGINT・CAS・冪等性・429・v1→v2移行・暗号化書き出し",
    w01.ok ? "vitest (remote-sync-w01 + adapters + store-and-sync) ALL PASS" : w01.output.slice(-300),
  );

  // 3. W02 Real Local PostgreSQL 16 RLS, Composite FKs, Atomic Reset, Tombstone & Synthetic Restore
  const hasPg = existsSync("/usr/lib/postgresql/16/bin/initdb") || runCmd("which", ["initdb"], V2_DIR).ok;
  if (!hasPg) {
    add("PA-DB-W02", "BLOCKED", "実 PostgreSQL 16 RLS・複合 FK・合成復元検証", "ローカル環境で PostgreSQL initdb 未導入のため BLOCKED");
  } else {
    const w02 = runCmd("npm", ["run", "verify:w02:pg"], V2_DIR);
    add(
      "PA-DB-W02",
      w02.ok ? "PASS" : "FAIL",
      "実 PostgreSQL 16 非所有者 NOBYPASSRLS・全 8 テーブル FORCE RLS・複合 FK・SECURITY DEFINER・合成復元巻戻し検知",
      w02.ok ? "verify:w02:pg 11/11 PASS" : w02.output.slice(-300),
    );
  }

  // 4. Boundary, Ontology, Content (10 cases), Patient (55 Condition Mixes, TIER_3 isolation) & H3 UX Reactivity
  const val = runCmd("npm", ["run", "validate:all"], V2_DIR);
  add(
    "PA-DATA-SAFETY",
    val.ok ? "PASS" : "FAIL",
    "共通オントロジー・医療者合成 10 症例・当事者 55 Condition Mix・TIER_3 厳格隔離・禁止表現 0 件",
    val.ok ? "validate:all 違反 0 件" : val.output.slice(-300),
  );

  const boundaryUx = runCmd(
    "npx",
    ["vitest", "run", "tests/shared/boundary.test.ts", "tests/ux/svg-and-audio-reactivity.test.tsx", "tests/verify-dist.test.ts"],
    V2_DIR,
  );
  add(
    "PA-BOUNDARY-UX",
    boundaryUx.ok ? "PASS" : "FAIL",
    "医療者⇔当事者境界遮断・姉妹アプリ非共有・全 8 SVG/既定無音 Web Audio・診察室隔離・SW 検証",
    boundaryUx.ok ? "vitest (boundary + svg-and-audio-reactivity + verify-dist) ALL PASS" : boundaryUx.output.slice(-300),
  );

  // 5. Production dist integrity (no sourcemaps, chunks < 500 kB, SW precache, /api & /auth excluded)
  const distAudit = runCmd("npm", ["run", "verify:dist"], V2_DIR);
  add(
    "PA-DIST-SW",
    distAudit.ok ? "PASS" : "FAIL",
    "本番成果物・SW 非キャッシュ規約（/api・/auth・no-store・private）・チャンク分割監査",
    distAudit.ok ? "verify:dist 違反 0 件" : distAudit.output.slice(-300),
  );

  // 6. Protected assets untouched + zero sister-app live launchUrl + zero raw hex in patient.css + zero suppression comments
  const protectedDiff = runCmd(
    "git",
    ["diff", BASELINE_SHA, "--", "public/", "vercel.json", "README.md", "v2/gateway/"],
    REPO_ROOT,
  );
  const sisterAppsText = readFileSync(path.join(V2_DIR, "data", "shared", "sister-apps.json"), "utf8");
  const hasLiveLaunchUrl = /"launchUrl"\s*:\s*"https?:\/\//u.test(sisterAppsText);
  const patientCss = readFileSync(path.join(V2_DIR, "src", "styles", "patient.css"), "utf8");
  const rawHexMatches = patientCss.match(/#[0-9a-fA-F]{3,8}\b/gu) ?? [];
  const codeFiles = [
    ...collectFilesRecursive(path.join(V2_DIR, "src"), (f) => /\.(?:ts|tsx)$/u.test(f)),
    ...collectFilesRecursive(path.join(V2_DIR, "sync-api"), (f) => /\.(?:ts|tsx)$/u.test(f)),
    ...collectFilesRecursive(path.join(V2_DIR, "tests"), (f) => /\.(?:ts|tsx)$/u.test(f)),
    ...collectFilesRecursive(path.join(V2_DIR, "e2e"), (f) => /\.(?:ts|tsx)$/u.test(f)),
  ];
  const suppressionHits: string[] = [];
  for (const file of codeFiles) {
    const body = readFileSync(file, "utf8");
    if (/@ts-ignore|@ts-nocheck|eslint-disable|\.skip\(|\.only\(/u.test(body)) {
      suppressionHits.push(path.relative(V2_DIR, file));
    }
  }
  const invariantsOk =
    protectedDiff.ok &&
    protectedDiff.output === "" &&
    !hasLiveLaunchUrl &&
    rawHexMatches.length === 0 &&
    suppressionHits.length === 0;
  add(
    "PA-INVARIANTS",
    invariantsOk ? "PASS" : "FAIL",
    "保護資産無変更・姉妹アプリ実リンク未開放・patient.css 生 hex 0 件・品質抑制コメント 0 件",
    `protectedDiffBytes=${String(protectedDiff.output.length)}, liveLaunchUrl=${String(hasLiveLaunchUrl)}, patientCssRawHex=${String(rawHexMatches.length)}, suppressions=${String(suppressionHits.length)}`,
  );

  // 7. Honest NOT_RUN human / real-device / real-cloud gates (never upgraded by automation)
  add("GATE-PASSKEY", "NOT_RUN", "実 Passkey（WebAuthn 実認証器・UV・Origin/RP ID 実署名検証）", "実認証器・実ドメイン未接続のため NOT_RUN");
  add("GATE-CLOUD-PITR", "NOT_RUN", "実 Neon / Cloudflare Pages+Access / 別 Origin 同期 / 実 PITR バックアップ復旧", "実クラウド未作成・未接続のため NOT_RUN（Ask first）");
  add("GATE-MEDICAL", "NOT_RUN", "独立精神科専門医による医学レビュー（医療者 10 症例・当事者教材/55 Mix）", "人間レビュー未実施のため NOT_RUN");
  add("GATE-READER", "NOT_RUN", "医療者・状態別当事者による形成的読者観察", "人間観察未実施のため NOT_RUN");
  add("GATE-DEVICE", "NOT_RUN", "実機 QA（iOS Safari・Android Chrome・Firefox・VoiceOver・TalkBack・実機印刷）", "実機検証未実施のため NOT_RUN");
  add("GATE-LEGAL", "NOT_RUN", "医療法務・SaMD 非該当確認・プライバシーポリシー・個人情報保護評価", "法務確認未実施のため NOT_RUN");
  add("GATE-SISTER", "NOT_RUN", "姉妹アプリ（MI practice / Sleep アトリエ）実ディープリンク開放", "別ゲート承認前のため NOT_RUN");

  const counts: Record<GateStatus, number> = { PASS: 0, FAIL: 0, BLOCKED: 0, NOT_RUN: 0 };
  for (const r of records) {
    counts[r.status] += 1;
  }
  console.log(
    `\nProduct Acceptance Summary: PASS=${String(counts.PASS)}, FAIL=${String(counts.FAIL)}, BLOCKED=${String(counts.BLOCKED)}, NOT_RUN=${String(counts.NOT_RUN)}`,
  );
  if (counts.FAIL > 0) {
    process.exit(1);
  }
}

main();
