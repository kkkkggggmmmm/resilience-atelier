// Task 5: `npm run validate:ontology` checks the real data in v2/data/shared in one go, and fails loudly
// (exit code 1, rule name and target on stderr) when anything breaks the six rules or the coverage promises.
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { OntologyIssue } from "../../src/shared/issues.ts";
import type { SisterAppRegistryEntry } from "../../src/shared/ontology.ts";
import { checkCoverage, checkOntology, type OntologySources } from "../../src/shared/ontologyCheck.ts";
import { parseModuleFile, parseSisterAppFile } from "../../src/shared/parse.ts";
import { validateSisterAppRegistry } from "../../src/shared/validators.ts";

const v2Dir = fileURLToPath(new URL("../..", import.meta.url));
const dataDir = join(v2Dir, "data", "shared");
const fixtureDir = join(v2Dir, "tests", "fixtures", "ontology", "violations");

const readJson = (dir: string, name: string): unknown => JSON.parse(readFileSync(join(dir, name), "utf8"));
const realSources = (): OntologySources => ({
  modules: readJson(dataDir, "modules.json"),
  sisterApps: readJson(dataDir, "sister-apps.json"),
  forbiddenPhrases: readJson(dataDir, "forbidden-phrases.json"),
});
const keys = (issues: readonly OntologyIssue[]): string[] => issues.map((found) => `${found.rule} ${found.target} ${found.path}`);

const modules = parseModuleFile(readJson(dataDir, "modules.json")).value.modules;
const registry = parseSisterAppFile(readJson(dataDir, "sister-apps.json")).value;
const sleepAtelier = ((): SisterAppRegistryEntry => {
  const found = registry.apps.find((app) => app.appId === "sleep-atelier");
  if (found === undefined) {
    throw new Error("sleep-atelier is missing from the seed registry");
  }
  return found;
})();

const tempDirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "ontology-cli-"));
  tempDirs.push(dir);
  return dir;
};
const tempCopyOfData = (): string => {
  const dir = tempDir();
  cpSync(dataDir, dir, { recursive: true });
  return dir;
};
afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const runCli = (...args: string[]) =>
  spawnSync(process.execPath, ["scripts/validate-ontology.ts", ...args], { cwd: v2Dir, encoding: "utf8" });

describe("checkCoverage", () => {
  it("finds nothing missing in the seed data", () => {
    expect(checkCoverage(modules, registry)).toEqual([]);
  });

  it("names the legacy card that lost its module", () => {
    expect(keys(checkCoverage(modules.filter((module) => module.id !== "mod-company"), registry))).toEqual([
      "COVERAGE company legacyCardIds",
    ]);
  });

  it("reports a card claimed by two modules, so the reverse lookup stays unambiguous", () => {
    const doubled = modules.map((module) =>
      module.id === "mod-ask-line" ? { ...module, legacyCardIds: ["ask-line", "pause"] as const } : module,
    );
    const issues = checkCoverage(doubled, registry);
    expect(keys(issues)).toEqual(["COVERAGE pause legacyCardIds"]);
    expect(issues[0]?.message).toContain("mod-pause-reply");
    expect(issues[0]?.message).toContain("mod-ask-line");
  });

  it("lists every shelf, tier, theme, card and material when there are no modules", () => {
    const issues = checkCoverage([], registry);
    const count = (path: string): number => issues.filter((found) => found.path === path).length;
    expect([count("patientShelf"), count("riskTier"), count("legacyThemes"), count("legacyCardIds"), count("legacyMaterialIds")]).toEqual([
      5, 3, 8, 12, 4,
    ]);
    expect(issues.every((found) => found.rule === "COVERAGE")).toBe(true);
  });

  it("reports a known sister app that is missing from the registry", () => {
    const withoutMi = { ...registry, apps: registry.apps.filter((app) => app.appId !== "mi-practice") };
    expect(keys(checkCoverage(modules, withoutMi))).toEqual(["COVERAGE mi-practice apps"]);
  });
});

describe("validateSisterAppRegistry (rule 4 applied to the registry itself)", () => {
  const withApp = (patch: Partial<SisterAppRegistryEntry>) => ({ ...registry, apps: [{ ...sleepAtelier, ...patch }] });

  it("accepts the seed registry and a plain https base address", () => {
    expect(validateSisterAppRegistry(registry)).toEqual([]);
    expect(validateSisterAppRegistry(withApp({ launchUrl: "https://sleep.example/app/" }))).toEqual([]);
  });

  it.each([
    ["an http address", "http://sleep.example/"],
    ["a query on the base address", "https://sleep.example/?user=42"],
    ["a fragment", "https://sleep.example/#me"],
    ["credentials", "https://me:secret@sleep.example/"],
    ["something that is not a URL", "sleep atelier"],
  ])("refuses a base address with %s", (_label, launchUrl) => {
    expect(keys(validateSisterAppRegistry(withApp({ launchUrl })))).toContain("R4_SISTER_APP_LINK sleep-atelier launchUrl");
  });

  it("refuses a topic identifier that could carry personal data", () => {
    expect(keys(validateSisterAppRegistry(withApp({ topics: [{ topicSlug: "user=42", label: "x" }] })))).toEqual([
      "R4_SISTER_APP_LINK sleep-atelier topics[0].topicSlug",
    ]);
  });

  it("requires a boundary notice", () => {
    expect(keys(validateSisterAppRegistry(withApp({ boundaryNotice: " " })))).toEqual([
      "R4_SISTER_APP_LINK sleep-atelier boundaryNotice",
    ]);
  });
});

describe("checkOntology", () => {
  it("passes the seed data and counts what it checked", () => {
    const { issues, summary } = checkOntology(realSources());
    expect(issues).toEqual([]);
    expect(summary.modules).toBe(modules.length);
    expect(Object.values(summary.tiers).reduce((sum, count) => sum + count, 0)).toBe(summary.modules);
    expect([summary.shelves, summary.themes, summary.cards, summary.materials].map((count) => [count.covered, count.total])).toEqual([
      [5, 5],
      [8, 8],
      [12, 12],
      [4, 4],
    ]);
    expect([summary.sisterApps, summary.topics]).toEqual([2, 3]);
    expect(summary.phrases).toBeGreaterThan(0);
    expect([summary.medicalReviewNotRun, summary.readerCheckNotRun, summary.emptySourceIds]).toEqual([
      summary.modules,
      summary.modules,
      summary.modules,
    ]);
  });

  it("finds a PersonalResource hidden in a data file and names the module that carries it", () => {
    const sources = realSources();
    const raw = structuredClone(sources.modules) as { modules: Record<string, unknown>[] };
    const first = raw.modules[0];
    if (first === undefined) {
      throw new Error("no module in the seed data");
    }
    first.notes = [{ origin: "personal_resource", kind: "place", title: "駅裏の静かなベンチ" }];
    const { issues } = checkOntology({ ...sources, modules: raw });
    expect(keys(issues)).toContain("R6_PERSONAL_RESOURCE_BOUNDARY mod-pause-reply modules[0].notes[0]");
  });
});

describe("npm run validate:ontology (scripts/validate-ontology.ts)", () => {
  it("is wired to the package script", () => {
    const pkg = readJson(v2Dir, "package.json") as { scripts: Record<string, string> };
    expect(pkg.scripts["validate:ontology"]).toBe("node scripts/validate-ontology.ts");
  });

  it("passes the real data with exit code 0 and prints a summary", () => {
    const result = runCli();
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("違反 0 件");
    expect(result.stdout).toMatch(/当事者の棚\s+5\/5/u);
    expect(result.stdout).toMatch(/生活テーマ\s+8\/8/u);
    expect(result.stdout).toMatch(/現行カード\s+12\/12/u);
    expect(result.stdout).toMatch(/現行教材\s+4\/4/u);
    expect(result.stdout).toContain("NOT_RUN");
  });

  it("fails the violation fixture with exit code 1, naming the rule and the target on stderr", () => {
    const result = runCli("--data-dir", fixtureDir);
    expect(result.status).toBe(1);
    const lines = result.stderr.split("\n");
    for (const [rule, target] of [
      ["R1_TIER3_SELF_PRACTICE", "mod-r1-self-practice"],
      ["R2_TIER2_SAFETY_COPY", "mod-r2-missing-safety-copy"],
      ["R3_FORBIDDEN_ASSERTION", "mod-r3-cure-claim"],
      ["R4_SISTER_APP_LINK", "mod-r4-personal-query"],
      ["R4_SISTER_APP_LINK", "diary-lab"],
      ["R5_REFERENCE_INTEGRITY", "mod-r5-unregistered-app"],
      ["R6_PERSONAL_RESOURCE_BOUNDARY", "mod-r6-personal-resource"],
      ["COVERAGE", "body_foundation"],
    ] as const) {
      expect(
        lines.some((line) => line.includes(rule) && line.includes(target)),
        `${rule} ${target}`,
      ).toBe(true);
    }
  });

  it("fails on a file that is not valid JSON, naming the file", () => {
    const dir = tempCopyOfData();
    writeFileSync(join(dir, "modules.json"), '{ "version": "0.1.0", "modules": [');
    const result = runCli("--data-dir", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/SCHEMA\s+modules\.json/u);
  });

  it("fails when a legacy card loses its module", () => {
    const dir = tempCopyOfData();
    const file = readJson(dir, "modules.json") as { modules: { id: string }[] };
    file.modules = file.modules.filter((module) => module.id !== "mod-company");
    writeFileSync(join(dir, "modules.json"), JSON.stringify(file));
    const result = runCli("--data-dir", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/COVERAGE\s+company/u);
  });

  it("fails when the dictionary no longer passes its self-check", () => {
    const dir = tempCopyOfData();
    const file = readJson(dir, "forbidden-phrases.json") as { phrases: { id: string; mustNotMatch: string[] }[] };
    file.phrases[0]?.mustNotMatch.push("必ず治ります");
    writeFileSync(join(dir, "forbidden-phrases.json"), JSON.stringify(file));
    const result = runCli("--data-dir", dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/R3_FORBIDDEN_ASSERTION\s+cure-guarantee/u);
  });

  it("reports every missing file", () => {
    const result = runCli("--data-dir", tempDir());
    expect(result.status).toBe(1);
    for (const name of ["modules.json", "sister-apps.json", "forbidden-phrases.json"]) {
      expect(result.stderr).toContain(name);
    }
  });

  it("refuses an unknown option with exit code 2 and shows how to use it", () => {
    const result = runCli("--strict");
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--data-dir");
  });
});
