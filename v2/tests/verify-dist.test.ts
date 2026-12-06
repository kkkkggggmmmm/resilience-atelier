// Task 33 (TDD): Production dist integrity verifier (verify:dist).
// Checks: 0 source maps, all JS chunks < 500 kB, sw.js + manifest present & precache URLs exist,
// 0 leaked secret tokens, 0 prohibited legacy template colors (#1d5244 / #f6f3eb).
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { buildServiceWorkerSource } from "../scripts/pwaPlugin.ts";
import { verifyDistDirectory } from "../scripts/verify-dist.ts";

const tempDirs: string[] = [];

function makeTempDist(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "atelier-dist-test-"));
  tempDirs.push(dir);
  mkdirSync(path.join(dir, "assets"), { recursive: true });
  writeFileSync(path.join(dir, "index.html"), "<!doctype html><html lang='ja'><body>ok</body></html>", "utf8");
  writeFileSync(path.join(dir, "manifest.webmanifest"), '{"name":"ok"}', "utf8");
  writeFileSync(path.join(dir, "assets/index.js"), "console.log('ok');", "utf8");
  writeFileSync(
    path.join(dir, "sw.js"),
    'const PRECACHE_URLS = ["./", "./index.html", "./manifest.webmanifest", "./assets/index.js"];',
    "utf8",
  );
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("verifyDistDirectory (verify:dist)", () => {
  it("passes cleanly on a valid dist layout", () => {
    const dir = makeTempDist();
    const report = verifyDistDirectory(dir);
    expect(report.issues).toEqual([]);
    expect(report.precacheCount).toBe(4);
  });

  it("fails when source maps (.map), oversized JS (>500 kB), missing precache targets, secrets, or legacy template hex appear", () => {
    const dir = makeTempDist();
    writeFileSync(path.join(dir, "assets/index.js.map"), "{}", "utf8");
    writeFileSync(path.join(dir, "assets/huge.js"), "a".repeat(510_000), "utf8");
    writeFileSync(path.join(dir, "assets/leak.js"), 'const key = "sk-proj-secret1234567890"; const c = "#1d5244";', "utf8");
    writeFileSync(path.join(dir, "sw.js"), 'const PRECACHE_URLS = ["./", "./missing-file.js"];', "utf8");

    const report = verifyDistDirectory(dir);
    const rules = new Set(report.issues.map((item) => item.rule));
    expect(rules.has("NO_SOURCEMAP")).toBe(true);
    expect(rules.has("CHUNK_SIZE_LIMIT")).toBe(true);
    expect(rules.has("PRECACHE_INTEGRITY")).toBe(true);
    expect(rules.has("NO_SECRET_OR_LEGACY_COLOR")).toBe(true);
  });

  it("generates a syntactically valid offline Service Worker that uses ignoreVary: true, skips /api/ & /auth/, and refuses caching no-store/private/Set-Cookie", () => {
    const sw = buildServiceWorkerSource("atelier-v2-test1234", ["./", "./index.html", "./assets/index.js"]);
    const transpiled = ts.transpileModule(sw, {
      fileName: "sw.js",
      reportDiagnostics: true,
      compilerOptions: { allowJs: true, target: ts.ScriptTarget.ES2023 },
    });
    expect(transpiled.diagnostics ?? []).toEqual([]);
    expect(sw).toContain('cache.match(request, { ignoreVary: true })');
    expect(sw).toContain('cache.match("./index.html", { ignoreVary: true })');
    expect(sw).toContain('request.method !== "GET"');
    expect(sw).toContain('segment === "api" || segment === "auth"');
    expect(sw).toContain("no-store");
    expect(sw).toContain("private");
    expect(sw).toContain("set-cookie");
  });
});
