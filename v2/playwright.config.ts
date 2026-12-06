import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const SYSTEM_CHROME = "/usr/bin/google-chrome";
const useSystemChrome = existsSync(SYSTEM_CHROME);

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 1,
  fullyParallel: false,
  reporter: "list",
  use: {
    headless: true,
    launchOptions: useSystemChrome ? { executablePath: SYSTEM_CHROME } : {},
  },
  projects: [
    {
      name: "default-offline-shell",
      testMatch: /phase[2345].*\.spec\.ts/,
      use: { baseURL: "http://127.0.0.1:4173" },
    },
    {
      name: "conference-fallback",
      testMatch: /conference-fallback\.spec\.ts/,
      use: { baseURL: "http://127.0.0.1:4174" },
    },
  ],
  webServer: [
    {
      command: "npm run preview -- --host 127.0.0.1 --port 4173 --strictPort",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: !process.env["CI"],
    },
    {
      command: "VITE_CONFERENCE_ENDPOINT=http://127.0.0.1:4174/api/conference npm run dev -- --host 127.0.0.1 --port 4174 --strictPort",
      url: "http://127.0.0.1:4174",
      reuseExistingServer: !process.env["CI"],
    },
  ],
});
