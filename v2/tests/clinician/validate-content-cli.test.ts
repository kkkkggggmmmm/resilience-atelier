// Task 11: `npm run validate:content` checks the clinician content in one go and fails loudly
// (exit code 1, rule name, target and path on stderr) when anything breaks rules C1–C10 or the coverage promises.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { CONTENT_RULES } from "../../src/clinician/model/contentIssues.ts";

const v2Dir = fileURLToPath(new URL("../..", import.meta.url));
const dataDir = join(v2Dir, "data", "clinician");
const fixtureDir = join(v2Dir, "tests", "fixtures", "content", "violations");

const runCli = (...args: string[]) =>
  spawnSync(process.execPath, ["scripts/validate-content.ts", ...args], { cwd: v2Dir, encoding: "utf8" });

const tempDirs: string[] = [];
const tempCopy = (from: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "content-cli-"));
  tempDirs.push(dir);
  cpSync(from, dir, { recursive: true });
  return dir;
};
afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("validate:content on the real data", () => {
  it("passes, lists all ten V1 cases (V1a + V1b) and states that the human reviews have not run", () => {
    const result = runCli();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("症例            10 件（必須: C-01・C-02・C-03・C-04・C-05・C-06・C-07・C-08・C-09・C-10）");
    for (const id of ["C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10"]) {
      expect(result.stdout).toContain(`${id}: 医学レビュー 未実施（NOT_RUN）・読者観察 未実施（NOT_RUN）`);
    }
    expect(result.stdout).toContain("根拠台帳        48 件");
    expect(result.stdout).toContain("動的図解        5 本");
    expect(result.stdout).toContain("医学レビュー未実施 10/10 症例・読者観察未実施 10/10 症例");
    expect(result.stdout).toContain("違反 0 件");
  });
});

describe("validate:content on the violation fixture", () => {
  it("fails with exit code 1 and reports every rule", () => {
    const result = runCli("--data-dir", fixtureDir);
    expect(result.status).toBe(1);
    for (const rule of Object.keys(CONTENT_RULES)) {
      expect(result.stderr).toContain(`✗ ${rule}  `);
    }
    expect(result.stderr).toContain("SCHEMA  C-01  patientName");
    expect(result.stderr).toContain("C7_NO_PRESCRIBING  C-02  facts[3].text");
  });
});

describe("validate:content input handling", () => {
  it("reports a broken JSON file by name and stops there", () => {
    const dir = tempCopy(fixtureDir);
    writeFileSync(join(dir, "evidence", "sources.json"), "{ not json");
    const result = runCli("--data-dir", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("sources.json");
    expect(result.stderr).toContain("JSON として読めません");
  });

  it("reports a case whose file name does not match its ID", () => {
    const dir = tempCopy(fixtureDir);
    const raw = readFileSync(join(dir, "cases", "C-02.json"), "utf8");
    writeFileSync(join(dir, "cases", "C-04.json"), raw);
    const result = runCli("--data-dir", dir);
    expect(result.stderr).toContain("ファイル名（C-04.json）と症例 ID（C-02）が一致しません");
  });

  it("exits with 2 on usage errors and 0 on --help", () => {
    expect(runCli("--unknown").status).toBe(2);
    expect(runCli("--data-dir").status).toBe(2);
    const help = runCli("--help");
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--shared-dir");
  });

  it("reads the shared ontology from --shared-dir", () => {
    const result = runCli("--data-dir", dataDir, "--shared-dir", join(v2Dir, "tests", "fixtures", "missing"));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("modules.json");
  });
});
