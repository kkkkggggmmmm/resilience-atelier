// Task 1: the v2/ workspace skeleton keeps the promises of tasks/todo.md.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const v2Dir = fileURLToPath(new URL("..", import.meta.url));
const read = (relative: string): string => readFileSync(path.join(v2Dir, relative), "utf8");
const readJson = (relative: string): unknown => JSON.parse(read(relative));
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

describe("v2 workspace skeleton", () => {
  it("defines the typecheck, test, build and lint scripts", () => {
    const pkg = readJson("package.json");
    expect(isRecord(pkg) && isRecord(pkg.scripts)).toBe(true);
    const scripts = (pkg as { scripts: Record<string, unknown> }).scripts;
    for (const name of ["typecheck", "test", "build", "lint"]) {
      expect(typeof scripts[name], `script "${name}"`).toBe("string");
    }
  });

  it("turns on the strict compiler flags the plan requires in tsconfig.json", () => {
    const tsconfig = readJson("tsconfig.json");
    expect(isRecord(tsconfig) && isRecord(tsconfig.compilerOptions)).toBe(true);
    expect((tsconfig as { compilerOptions: unknown }).compilerOptions).toMatchObject({
      strict: true,
      noUncheckedIndexedAccess: true,
      noImplicitOverride: true,
    });
  });

  it("writes the production build to v2/dist", async () => {
    const { default: config } = await import("../vite.config.ts");
    const outDir = config.build?.outDir;
    expect(typeof outDir).toBe("string");
    expect(path.resolve(v2Dir, outDir ?? "")).toBe(path.join(v2Dir, "dist"));
  });

  it("links a web app manifest from index.html", () => {
    const html = read("index.html");
    expect(html).toMatch(/<html lang="ja">/);
    expect(html).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest">/);
    expect(html).toMatch(/<script type="module" src="\/src\/main\.tsx"><\/script>/);
  });

  it("ships a manifest that describes an installable Japanese app with existing icons", () => {
    const manifest = readJson("public/manifest.webmanifest");
    expect(manifest).toMatchObject({ lang: "ja", display: "standalone", start_url: "./", scope: "./" });
    const icons = (manifest as { icons?: unknown }).icons;
    expect(Array.isArray(icons)).toBe(true);
    const list = icons as { src: string; sizes: string; purpose?: string }[];
    const sizes = list.map((icon) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(list.some((icon) => icon.purpose === "maskable")).toBe(true);
    for (const icon of list) {
      expect(existsSync(path.join(v2Dir, "public", icon.src)), icon.src).toBe(true);
    }
  });
});
