// Task 7: clinician code never reaches patient data (spec/SPEC-architecture-and-roadmap.md §3.3).
// Two independent guards: the ESLint rule in eslint.config.js (direct imports) and this structural test, which reads
// every clinician source with the TypeScript parser and also follows its imports through shared code.
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const v2Dir = fileURLToPath(new URL("../..", import.meta.url));
const srcDir = join(v2Dir, "src");

/** Browser storage that only the patient-side storage adapter may touch. */
const STORAGE_GLOBALS = new Set(["localStorage", "sessionStorage", "indexedDB"]);
/** Names a clinician file must not import, even from shared code. */
const PERSONAL_RESOURCE_NAMES = new Set(["PersonalResource", "PersonalResourceKind"]);

interface ImportFact {
  readonly specifier: string;
  readonly names: readonly string[];
  readonly line: number;
}

interface StorageFact {
  readonly name: string;
  readonly line: number;
}

interface SourceTree {
  /** Paths relative to src/, with "/" separators. */
  readonly files: readonly string[];
  readonly read: (file: string) => string | undefined;
}

/** Lists the module specifiers a source imports (in any form) and every direct mention of browser storage. */
function inspectSource(file: string, text: string): { imports: ImportFact[]; storage: StorageFact[] } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const imports: ImportFact[] = [];
  const storage: StorageFact[] = [];
  const lineOf = (node: ts.Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const names: string[] = [];
      if (clause?.name !== undefined) {
        names.push("default");
      }
      const bindings = clause?.namedBindings;
      if (bindings !== undefined) {
        if (ts.isNamespaceImport(bindings)) {
          names.push("*");
        } else {
          names.push(...bindings.elements.map((element) => (element.propertyName ?? element.name).text));
        }
      }
      imports.push({ specifier: node.moduleSpecifier.text, names, line: lineOf(node) });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.exportClause;
      const names = clause !== undefined && ts.isNamedExports(clause) ? clause.elements.map((element) => (element.propertyName ?? element.name).text) : ["*"];
      imports.push({ specifier: node.moduleSpecifier.text, names, line: lineOf(node) });
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const isImportCall = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
      if ((isImportCall || isRequire) && first !== undefined && ts.isStringLiteralLike(first)) {
        imports.push({ specifier: first.text, names: ["*"], line: lineOf(node) });
      }
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      imports.push({ specifier: node.argument.literal.text, names: ["*"], line: lineOf(node) });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const reference = node.moduleReference.expression;
      if (ts.isStringLiteral(reference)) {
        imports.push({ specifier: reference.text, names: ["*"], line: lineOf(node) });
      }
    }
    if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && STORAGE_GLOBALS.has(node.text)) {
      storage.push({ name: node.text, line: lineOf(node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { imports, storage };
}

function resolveImport(from: string, specifier: string, tree: SourceTree): string | undefined {
  if (!specifier.startsWith(".")) {
    return undefined;
  }
  const joined = posix.normalize(posix.join(posix.dirname(from), specifier));
  if (joined.startsWith("..")) {
    return undefined;
  }
  const known = new Set(tree.files);
  return [joined, `${joined}.ts`, `${joined}.tsx`, `${joined}/index.ts`, `${joined}/index.tsx`].find((candidate) => known.has(candidate)) ?? joined;
}

/** Why an import is not allowed from clinician code (directly or through shared code), or undefined if it is fine. */
function forbiddenTarget(specifier: string, resolved: string | undefined): string | undefined {
  const segments = [...specifier.split("/"), ...(resolved?.split("/") ?? [])];
  if (segments.includes("patient") || segments.includes("sync-api")) {
    return "当事者版のコード・同期 API";
  }
  const base = (resolved ?? specifier).split("/").at(-1) ?? "";
  if (base.startsWith("storageAdapter")) {
    return "当事者用の端末内保存（storageAdapter）";
  }
  if (base.startsWith("cryptoAdapter")) {
    return "当事者用の暗号化同期（cryptoAdapter）";
  }
  if (base.startsWith("syncAdapter") || base.startsWith("remoteSyncAdapter")) {
    return "当事者用の暗号化同期（syncAdapter/remoteSyncAdapter）";
  }
  if (base.startsWith("platformRegistry")) {
    return "当事者用の端末保存・同期レジストリ（platformRegistry）";
  }
  if (base.startsWith("persistAdapter")) {
    return "当事者用の端末内保存の申請（persistAdapter）";
  }
  return undefined;
}

/** Walks every root and everything it imports inside src/, and describes each way it could reach patient data. */
function findViolations(tree: SourceTree, roots: readonly string[]): string[] {
  const violations: string[] = [];
  for (const root of roots) {
    const seen = new Set<string>();
    const walk = (file: string, chain: readonly string[]): void => {
      if (seen.has(file)) {
        return;
      }
      seen.add(file);
      const text = tree.read(file);
      if (text === undefined) {
        return;
      }
      const path = [...chain, file].join(" → ");
      const facts = inspectSource(file, text);
      for (const access of facts.storage) {
        violations.push(`${path}:${String(access.line)} がブラウザの保存領域（${access.name}）に直接触れています`);
      }
      for (const fact of facts.imports) {
        const resolved = resolveImport(file, fact.specifier, tree);
        const reason = forbiddenTarget(fact.specifier, resolved);
        if (reason !== undefined) {
          violations.push(`${path}:${String(fact.line)} が${reason}を読み込んでいます（${fact.specifier}）`);
          continue;
        }
        const personal = fact.names.filter((name) => PERSONAL_RESOURCE_NAMES.has(name));
        if (file.startsWith("clinician/") && personal.length > 0) {
          violations.push(`${path}:${String(fact.line)} が当事者の暮らしの支え（${personal.join("、")}）を読み込んでいます`);
        }
        if (resolved !== undefined) {
          walk(resolved, [...chain, file]);
        }
      }
    };
    walk(root, []);
  }
  return violations;
}

function listSources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/u.test(entry.name))
    .map((entry) => relative(srcDir, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .sort();
}

const diskTree: SourceTree = {
  files: listSources(srcDir),
  read: (file) => readFileSync(join(srcDir, file), "utf8"),
};

const sampleTree = (files: Record<string, string>): SourceTree => ({
  files: Object.keys(files),
  read: (file) => files[file],
});

describe("the clinician → patient data boundary (structural test)", () => {
  const clinicianFiles = diskTree.files.filter((file) => file.startsWith("clinician/"));

  it("finds the clinician sources it has to check", () => {
    expect(clinicianFiles).toContain("clinician/model/types.ts");
  });

  it("keeps every clinician source, and everything it imports, away from patient code, browser storage and the crypto adapter", () => {
    expect(findViolations(diskTree, clinicianFiles)).toEqual([]);
  });

  it.each([
    ["a patient import", 'import { pocket } from "../../patient/pocket.ts";'],
    ["a type-only patient import", 'import type { Pocket } from "../../patient/types.ts";'],
    ["a re-export of patient code", 'export * from "../patient/index.ts";'],
    ["a dynamic import of the storage adapter", 'export const load = () => import("../../adapters/storageAdapter.ts");'],
    ["the crypto adapter", 'import { encryptJson } from "../../adapters/cryptoAdapter.ts";'],
    ["the sync adapter", 'import { createLocalVaultSyncTransport } from "../../adapters/syncAdapter.ts";'],
    ["the remote sync adapter", 'import { createUnconfiguredRemoteSyncTransport } from "../../adapters/remoteSyncAdapter.ts";'],
    ["the sync-api directory", 'import { createSyncApiHandler } from "../../../sync-api/handler.ts";'],
    ["the platform registry", 'import { createWebPlatformAdapters } from "../../adapters/platformRegistry.ts";'],
    ["the persistent-storage adapter", 'import { createPersistAdapter } from "../../adapters/persistAdapter.ts";'],
    ["a patient type in a type query", 'export type Pocket = import("../../patient/types.ts").Pocket;'],
    ["require()", 'const pocket = require("../../patient/pocket");'],
    ["the PersonalResource type", 'import type { PersonalResource } from "../../shared/ontology.ts";'],
    ["localStorage", 'localStorage.setItem("a", "b");'],
    ["window.indexedDB", 'window.indexedDB.open("x");'],
    ["sessionStorage looked up by name", 'Reflect.get(globalThis, "sessionStorage");'],
  ])("catches %s in a clinician file", (_label, code) => {
    expect(findViolations(sampleTree({ "clinician/case/sample.ts": code }), ["clinician/case/sample.ts"])).toHaveLength(1);
  });

  it("catches a forbidden import reached through shared code, and names the chain", () => {
    const tree = sampleTree({
      "clinician/case/sample.ts": 'import { helper } from "../../shared/helper.ts";',
      "shared/helper.ts": 'export { createIndexedDbStorage as helper } from "../adapters/storageAdapter.ts";',
    });
    expect(findViolations(tree, ["clinician/case/sample.ts"])).toEqual([
      "clinician/case/sample.ts → shared/helper.ts:1 が当事者用の端末内保存（storageAdapter）を読み込んでいます（../adapters/storageAdapter.ts）",
    ]);
  });

  it("catches browser storage used by shared code that a clinician file imports", () => {
    const tree = sampleTree({
      "clinician/case/sample.ts": 'import { remember } from "../../shared/memo.ts";',
      "shared/memo.ts": 'export const remember = (text: string) => localStorage.setItem("memo", text);',
    });
    expect(findViolations(tree, ["clinician/case/sample.ts"])).toEqual([
      "clinician/case/sample.ts → shared/memo.ts:1 がブラウザの保存領域（localStorage）に直接触れています",
    ]);
  });

  it("ignores comments and allows shared code, other adapters and the other ontology names", () => {
    const tree = sampleTree({
      "clinician/case/sample.ts": [
        "// localStorage and indexedDB are never used here; the patient side lives in ../../patient/.",
        'import { ok } from "../../shared/result.ts";',
        'import { PATIENT_SHELVES } from "../../shared/ontology.ts";',
        'import { telHref } from "../../adapters/externalLinkAdapter.ts";',
      ].join("\n"),
      "shared/result.ts": "export const ok = 1;",
      "shared/ontology.ts": "export const PATIENT_SHELVES = [];",
      "adapters/externalLinkAdapter.ts": "export const telHref = 1;",
    });
    expect(findViolations(tree, ["clinician/case/sample.ts"])).toEqual([]);
  });

  it("keeps every patient source away from clinician case data and clinician views", () => {
    const patientFiles = diskTree.files.filter((file) => file.startsWith("patient/"));
    expect(patientFiles.length).toBeGreaterThan(0);
    const leaks: string[] = [];
    for (const file of patientFiles) {
      const text = diskTree.read(file) ?? "";
      const { imports } = inspectSource(file, text);
      for (const fact of imports) {
        if (fact.specifier.includes("/clinician/") || fact.specifier.endsWith("/clinician")) {
          leaks.push(`${file}:${String(fact.line)} imports ${fact.specifier}`);
        }
      }
    }
    expect(leaks).toEqual([]);
  });
});

describe("the ESLint rule for clinician code", () => {
  // Under CI=true, typescript-eslint's automatic singleRun mode parses the on-disk file instead of the in-memory
  // snippet passed to eslint.lintText(). Disable singleRun inference here so lintText() always inspects the snippet.
  const eslint = new ESLint({
    cwd: v2Dir,
    overrideConfig: {
      languageOptions: {
        parserOptions: {
          disallowAutomaticSingleRunInference: true,
        },
      },
    },
  });
  const restrictedMessages = async (code: string, file: string): Promise<string[]> => {
    const [result] = await eslint.lintText(code, { filePath: join(srcDir, file) });
    return (result?.messages ?? [])
      .filter((message) => message.ruleId?.startsWith("no-restricted-") === true)
      .map((message) => `${String(message.line)} ${message.ruleId ?? ""}`);
  };

  it("reports each forbidden import and each direct use of browser storage", async () => {
    const code = [
      'import { pocket } from "../../patient/pocket.ts";',
      'import { encryptJson } from "../../adapters/cryptoAdapter.ts";',
      'import { createIndexedDbStorage } from "../../adapters/storageAdapter.ts";',
      'import { createLocalVaultSyncTransport } from "../../adapters/syncAdapter.ts";',
      'import { createUnconfiguredRemoteSyncTransport } from "../../adapters/remoteSyncAdapter.ts";',
      'import { createSyncApiHandler } from "../../../sync-api/handler.ts";',
      'import { createWebPlatformAdapters } from "../../adapters/platformRegistry.ts";',
      'import { createPersistAdapter } from "../../adapters/persistAdapter.ts";',
      'import type { PersonalResource } from "../../shared/ontology.ts";',
      "export const used = [pocket, encryptJson, createIndexedDbStorage, createLocalVaultSyncTransport, createUnconfiguredRemoteSyncTransport, createSyncApiHandler, createWebPlatformAdapters, createPersistAdapter, localStorage, window.indexedDB] as const;",
      "export type Kept = PersonalResource;",
    ].join("\n");
    expect(await restrictedMessages(code, "clinician/model/types.ts")).toEqual([
      "1 no-restricted-imports",
      "2 no-restricted-imports",
      "3 no-restricted-imports",
      "4 no-restricted-imports",
      "5 no-restricted-imports",
      "6 no-restricted-imports",
      "7 no-restricted-imports",
      "8 no-restricted-imports",
      "9 no-restricted-imports",
      "10 no-restricted-globals",
      "10 no-restricted-properties",
    ]);
  }, 60_000);

  it("applies only to clinician code (the same import is allowed elsewhere)", async () => {
    const code = ['import { createIndexedDbStorage } from "./adapters/storageAdapter.ts";', "export const make = createIndexedDbStorage;"].join("\n");
    expect(await restrictedMessages(code, "App.tsx")).toEqual([]);
  }, 60_000);
});
