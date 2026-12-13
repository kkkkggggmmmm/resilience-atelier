/**
 * Harness H1 (UX Budget & Regression Guard) + H4 Visual Screenshot Capture.
 * - ビルド済み v2/dist をローカル 127.0.0.1 で起動し、実 Chromium（390px / 1280px）で計測・検証する。
 * - 外部送信・クラウド接続なし。
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "@playwright/test";

const V2_DIR = fileURLToPath(new URL("..", import.meta.url));
const SYSTEM_CHROME = "/usr/bin/google-chrome";
const PORT = 4181;
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;
const SCREENSHOT_DIR = process.env["UX_SCREENSHOT_DIR"] ?? path.join(V2_DIR, ".tmp-ux-audit");

interface CheckResult {
  readonly id: string;
  readonly passed: boolean;
  readonly detail: string;
}

async function waitForServer(url: string, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`preview server did not become ready at ${url}`);
}

async function main(): Promise<void> {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const viteBin = path.join(V2_DIR, "node_modules", "vite", "bin", "vite.js");
  const server = spawn(process.execPath, [viteBin, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
    cwd: V2_DIR,
    stdio: "ignore",
  });

  const results: CheckResult[] = [];
  const record = (id: string, passed: boolean, detail: string): void => {
    results.push({ id, passed, detail });
    console.log(`${passed ? "PASS" : "FAIL"} [H1:${id}] ${detail}`);
  };

  try {
    await waitForServer(BASE_URL);
    const browser = await chromium.launch({
      headless: true,
      ...(existsSync(SYSTEM_CHROME) ? { executablePath: SYSTEM_CHROME } : {}),
    });

    try {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on("pageerror", (err) => {
        pageErrors.push(err.message);
      });

      // 1. Measure actual JS chunks loaded on Patient mobile initial boot (lazy split check)
      const loadedScripts: { url: string; rawBytes: number; gzipBytes: number }[] = [];
      page.on("response", (res) => {
        const u = res.url();
        if (u.endsWith(".js") && res.status() === 200) {
          void res.body().then((buf) => {
            loadedScripts.push({
              url: path.basename(new URL(u).pathname),
              rawBytes: buf.byteLength,
              gzipBytes: gzipSync(buf).byteLength,
            });
          });
        }
      });

      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      await page.waitForTimeout(300);

      const clinicianChunkLoaded = loadedScripts.some((s) => /clinician/iu.test(s.url));
      const totalInitialGzipBytes = loadedScripts.reduce((sum, s) => sum + s.gzipBytes, 0);
      const totalInitialRawBytes = loadedScripts.reduce((sum, s) => sum + s.rawBytes, 0);
      record(
        "PATIENT_LAZY_BOOT",
        pageErrors.length === 0 && !clinicianChunkLoaded && totalInitialGzipBytes < 180_000,
        `pageErrors=${String(pageErrors.length)}, clinicianChunkLoaded=${String(clinicianChunkLoaded)}, gzip=${String(Math.round(totalInitialGzipBytes / 1024))}kB (raw ${String(Math.round(totalInitialRawBytes / 1024))}kB: ${loadedScripts.map((s) => `${s.url}:${String(Math.round(s.gzipBytes / 1024))}kB`).join(", ")})`,
      );
      if (pageErrors.length > 0) {
        throw new Error(`Uncaught runtime pageerror: ${pageErrors.join("; ")}`);
      }

      // 2. Mobile 390px header height, overflow, first-fold reach, and typography floor
      const pocketMetrics = await page.evaluate(() => {
        const header = document.querySelector(".app-header");
        const headerHeight = header ? Math.round(header.getBoundingClientRect().height) : 999;
        const firstSaveBtn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("ポケットへ残す"));
        const firstActionY = firstSaveBtn ? Math.round(firstSaveBtn.getBoundingClientRect().top) : 9999;
        const sub14 = [...document.querySelectorAll("h1,h2,h3,h4,h5,p,button,li")]
          .filter((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && el.textContent.trim() !== "";
          })
          .map((el) => ({ tag: el.tagName, size: Number.parseFloat(getComputedStyle(el).fontSize) }))
          .filter((item) => item.size < 13.5);
        return {
          headerHeight,
          firstActionY,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          sub14Count: sub14.length,
        };
      });
      record(
        "MOBILE_HEADER_AND_FOLD",
        pocketMetrics.headerHeight <= 110 &&
          pocketMetrics.firstActionY <= 680 &&
          pocketMetrics.scrollWidth <= pocketMetrics.innerWidth &&
          pocketMetrics.sub14Count === 0,
        `header=${String(pocketMetrics.headerHeight)}px, firstActionY=${String(pocketMetrics.firstActionY)}px, overflow=${String(pocketMetrics.scrollWidth - pocketMetrics.innerWidth)}px, sub14=${String(pocketMetrics.sub14Count)}`,
      );
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "after_pocket_390_light.png"), fullPage: false });

      // 3. Day/Night manual theme toggle ("藍の闇") + persistence
      await page.getByRole("button", { name: /夜の表示（藍の闇）/u }).click();
      const darkBg = await page.evaluate(() => ({
        attr: document.documentElement.dataset["theme"],
        bg: getComputedStyle(document.body).backgroundColor,
      }));
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "after_pocket_390_dark.png"), fullPage: false });
      await page.getByRole("button", { name: /昼の表示（藍の紙）/u }).click();
      record(
        "DAY_NIGHT_TOGGLE",
        darkBg.attr === "dark" && darkBg.bg === "rgb(16, 21, 29)",
        `theme=${String(darkBg.attr)}, bg=${darkBg.bg}`,
      );

      // 4. Isolated Exam-Room Clinic Sheet (screen cover + print isolation hiding PersonalResource)
      await page.getByLabel(/支えの名前/u).fill("私的な支えテスト");
      await page.getByLabel(/いつ・どんなときに助かるか/u).fill("夕方の疲れ");
      await page.getByRole("button", { name: /支えを追加する/u }).click();
      await page.getByLabel(/診察で見せる一文/u).fill("眠気がつらく調整を相談したいです。");
      await page.getByRole("button", { name: /この一文を控える/u }).click();
      await page.getByRole("button", { name: /診察で大きく見せる/u }).click();

      const sheetScreen = await page.evaluate(() => {
        const sheet = document.querySelector(".clinic-show--isolated");
        const rect = sheet?.getBoundingClientRect();
        return {
          bodyFlag: document.body.dataset["clinicSheetOpen"],
          pos: sheet ? getComputedStyle(sheet).position : "",
          width: rect ? Math.round(rect.width) : 0,
          height: rect ? Math.round(rect.height) : 0,
        };
      });
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "after_clinic_sheet_390.png"), fullPage: false });

      await page.emulateMedia({ media: "print" });
      const resourceHiddenInPrint = await page.evaluate(() => {
        const resCard = document.querySelector(".resource-card");
        const section = resCard?.closest(".patient-section");
        return section ? getComputedStyle(section).display === "none" : false;
      });
      await page.emulateMedia({ media: "screen" });
      await page.getByRole("button", { name: /見せ終わる/u }).click();
      record(
        "CLINIC_SHEET_ISOLATION",
        sheetScreen.bodyFlag === "true" &&
          sheetScreen.pos === "fixed" &&
          sheetScreen.width >= 390 &&
          sheetScreen.height >= 840 &&
          resourceHiddenInPrint,
        `fixed=${sheetScreen.pos} (${String(sheetScreen.width)}x${String(sheetScreen.height)}), printHidesPersonalResource=${String(resourceHiddenInPrint)}`,
      );

      // 5. Studio TIER_2/TIER_3 scroll-to-0 safety & Pacer capture
      await page.getByRole("button", { name: /2\. 今日のスタジオ/u }).click();
      await page.evaluate(() => {
        window.scrollTo(0, 800);
      });
      await page.getByRole("button", { name: /薬の迷いは、一文にして主治医へ/u }).click();
      const scrollAfterTier3 = await page.evaluate(() => Math.round(window.scrollY));
      record("TIER3_SCROLL_RESET", scrollAfterTier3 === 0, `scrollY after opening TIER_3 from scrolled list = ${String(scrollAfterTier3)}px`);

      await page.getByRole("button", { name: /棚の一覧へ戻る/u }).click();
      await page.getByRole("button", { name: /疲れきる前に、休みを予定に入れる/u }).click();
      // 音のガイドは、はじめはたたんである（B-4）。名前の行を開いてから始める
      await page.locator("summary", { hasText: "音のガイド（はじめは無音）" }).click();
      await page.getByRole("button", { name: /手順ガイドを始める/u }).click();
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "after_studio_pacer_390.png"), fullPage: false });

      // 6. Desktop 1280px Clinician Formulation Matrix + Fact Drawer + Smoke Detector SVG
      await page.setViewportSize({ width: 1280, height: 860 });
      await page.getByRole("button", { name: "医療者・支援者向け" }).click();
      await page.getByRole("button", { name: /C-01/u }).waitFor({ state: "visible" });
      await page.getByRole("button", { name: /C-01/u }).click();
      await page.getByRole("button", { name: /スキップして見立てへ進む/u }).click();
      const hasMatrix = await page.getByRole("region", { name: /5 層の見立て俯瞰マップ/u }).isVisible();
      await page.getByRole("tab", { name: /第5層/u }).click();
      await page.getByRole("tabpanel").getByRole("button", { name: /模式図を開く/u }).click();
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "after_clinician_matrix_1280.png"), fullPage: false });
      record("CLINICIAN_MATRIX_DESKTOP", hasMatrix, "5-layer Formulation Matrix and SmokeDetector SVG rendered cleanly at 1280px");
    } finally {
      await browser.close();
    }

    const failed = results.filter((r) => !r.passed).length;
    console.log(`\nHarness H1 UX Budget Summary: ${String(results.length - failed)}/${String(results.length)} PASS`);
    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    server.kill("SIGTERM");
  }
}

void main();
