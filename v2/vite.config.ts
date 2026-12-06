import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { pwaOfflinePlugin } from "./scripts/pwaPlugin.ts";

/**
 * Vite builds the app; Vitest reuses the same file for its test settings.
 * The build always lands in v2/dist, never in the repository root (which holds the public sample).
 */
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [react(), pwaOfflinePlugin()],
  build: {
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    emptyOutDir: true,
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "vendor-react", test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/ },
            {
              name: "shared-core",
              test: /[\\/](?:src[\\/](?:shared|adapters)|data[\\/]shared|src[\\/]clinician[\\/]model[\\/]types\.ts$|src[\\/]shell[\\/](?:icons\.tsx|ontologyData\.ts)$)/,
              includeDependenciesRecursively: false,
            },
            { name: "clinician-data", test: /[\\/]data[\\/]clinician[\\/]/, includeDependenciesRecursively: false },
            {
              name: "clinician-app",
              test: /[\\/]src[\\/]clinician[\\/](?!model[\\/]types\.ts$)/,
              includeDependenciesRecursively: false,
            },
            { name: "patient-app", test: /[\\/](?:src|data)[\\/]patient[\\/]/, includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    environment: "node",
    restoreMocks: true,
  },
});
