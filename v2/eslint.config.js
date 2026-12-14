// ESLint (an automatic checker for code mistakes and project rules), flat config.
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist/", "node_modules/", "coverage/", "playwright-report/", "test-results/"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        project: ["./tsconfig.json", "./tsconfig.test.json", "./tsconfig.node.json"],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["scripts/**/*.ts", "gateway/**/*.ts", "sync-api/**/*.ts", "e2e/**/*.ts", "tests/**/*.{ts,tsx}", "vite.config.ts", "playwright.config.ts"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  // Clinician code never reaches patient data (spec/SPEC-architecture-and-roadmap.md §3.3):
  // no patient code, no on-device storage or encrypted sync, no PersonalResource, no browser storage.
  // tests/shared/boundary.test.ts checks the same boundary, including imports that go through shared code.
  {
    files: ["src/clinician/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { regex: "(^|/)patient(/|$)", message: "医療者版から当事者版のコード・データへはつなぎません。" },
            { regex: "(^|/)storageAdapter[^/]*$", message: "医療者版から当事者用の端末内保存へはつなぎません。" },
            { regex: "(^|/)cryptoAdapter[^/]*$", message: "医療者版から当事者用の暗号化同期へはつなぎません。" },
            { regex: "(^|/)syncAdapter[^/]*$", message: "医療者版から当事者用の暗号化同期へはつなぎません。" },
            { regex: "(^|/)remoteSyncAdapter[^/]*$", message: "医療者版から当事者用のクラウド暗号化同期へはつなぎません。" },
            { regex: "(^|/)sync-api(/|$)", message: "医療者版から当事者用の同期 API へはつなぎません。" },
            { regex: "(^|/)platformRegistry[^/]*$", message: "医療者版から当事者用の端末保存・同期レジストリへはつなぎません。" },
            { regex: "(^|/)persistAdapter[^/]*$", message: "医療者版から当事者用の端末内保存（消さないでと頼む手続き）へはつなぎません。" },
            {
              regex: "(^|/)shared/ontology(\\.ts)?$",
              importNames: ["PersonalResource", "PersonalResourceKind"],
              message: "医療者版は当事者の暮らしの支え（PersonalResource）を扱いません。",
            },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        ...["localStorage", "sessionStorage", "indexedDB"].map((name) => ({
          name,
          message: "医療者版はブラウザの保存領域を直接使いません。",
        })),
      ],
      "no-restricted-properties": [
        "error",
        ...["window", "globalThis", "self"].flatMap((object) =>
          ["localStorage", "sessionStorage", "indexedDB"].map((property) => ({
            object,
            property,
            message: "医療者版はブラウザの保存領域を直接使いません。",
          })),
        ),
      ],
    },
  },
  {
    files: ["**/*.js"],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
]);
