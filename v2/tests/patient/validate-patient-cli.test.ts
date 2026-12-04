// Task 24 (TDD): validate:patient CLI contract (real data exit 0, human review NOT_RUN honesty, --help exit 0, usage exit 2).
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const v2Dir = fileURLToPath(new URL("../..", import.meta.url));
const scriptPath = fileURLToPath(new URL("../../scripts/validate-patient.ts", import.meta.url));

function runCli(args: readonly string[] = []): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [scriptPath, ...args], { cwd: v2Dir, encoding: "utf8" });
    return { status: 0, stdout, stderr: "" };
  } catch (error: unknown) {
    const err = error as { status?: number; stdout?: string; stderr?: string };
    return { status: err.status ?? 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

describe("validate:patient CLI", () => {
  it("passes on the real patient data and states that medical review and reader observation are NOT_RUN", () => {
    const res = runCli();
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain("15 件");
    expect(res.stdout).toContain("TIER_3 隔離");
    expect(res.stdout).toContain("NOT_RUN");
    expect(res.stdout).toContain("違反 0 件");
  });

  it("prints help with exit 0 and fails unknown flags with exit 2", () => {
    expect(runCli(["--help"]).status).toBe(0);
    expect(runCli(["--unknown-flag"]).status).toBe(2);
  });
});
