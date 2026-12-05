/**
 * Harness H2 (WCAG 2.2 AA Live Contrast + Touch Targets + CDP Color Vision Deficiency Audit).
 * - AGENTS.md の色覚多様性・コントラスト点検ルールを自動実行する。
 * - 実 Chromium の CDP Emulation.setEmulatedVisionDeficiency（protanopia / deuteranopia / tritanopia）で
 *   当事者版・支援先・医療者版の図解＆バッジ画面を撮影し、視覚検証できるように保存する。
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const V2_DIR = fileURLToPath(new URL("..", import.meta.url));
const SYSTEM_CHROME = "/usr/bin/google-chrome";
const PORT = 4182;
const BASE_URL = `http://127.0.0.1:${String(PORT)}`;
const SCREENSHOT_DIR = process.env["UX_SCREENSHOT_DIR"] ?? path.join(V2_DIR, ".tmp-ux-audit");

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

  let failed = 0;
  const check = (id: string, ok: boolean, detail: string): void => {
    console.log(`${ok ? "PASS" : "FAIL"} [H2:${id}] ${detail}`);
    if (!ok) failed += 1;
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
      const cdp = await context.newCDPSession(page);

      // 1. Live Touch Target (>= 44px) & Contrast check on Patient Pocket & Support (Light + Dark)
      await page.goto(BASE_URL, { waitUntil: "networkidle" });
      const touchCheck = await page.evaluate(() => {
        const primaryButtons = [
          ...document.querySelectorAll(".app-header button, .space-nav button, .patient-btn, .theme-toggle-btn"),
        ];
        const tooSmall = primaryButtons
          .map((el) => ({
            text: el.textContent.trim().slice(0, 24),
            h: Math.round(el.getBoundingClientRect().height),
          }))
          .filter((item) => item.h > 0 && item.h < 44);
        return { checked: primaryButtons.length, tooSmall };
      });
      check(
        "TOUCH_TARGET_44PX",
        touchCheck.checked > 5 && touchCheck.tooSmall.length === 0,
        `checked=${String(touchCheck.checked)}, under44px=${JSON.stringify(touchCheck.tooSmall)}`,
      );

      // 2. Live WCAG AA contrast check helper (relative luminance on rendered rgb)
      const checkContrastOnPage = async (label: string): Promise<void> => {
        const report = await page.evaluate(() => {
          const parseRgb = (css: string): [number, number, number] | null => {
            const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(css);
            if (m === null) return null;
            return [Number(m[1]), Number(m[2]), Number(m[3])];
          };
          const lum = ([r, g, b]: [number, number, number]): number => {
            const ch = (v: number): number => {
              const s = v / 255;
              return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
          };
          const ratio = (a: [number, number, number], b: [number, number, number]): number => {
            const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
            return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
          };
          const effectiveBg = (el: Element): [number, number, number] => {
            let cur: Element | null = el;
            while (cur !== null) {
              const bg = getComputedStyle(cur).backgroundColor;
              if (bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") {
                const parsed = parseRgb(bg);
                if (parsed !== null) return parsed;
              }
              cur = cur.parentElement;
            }
            return [255, 255, 255];
          };

          const targets = [...document.querySelectorAll("h1, h2, p, button, a, .patient-chip, .evidence-badge")].filter(
            (el) => {
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && el.textContent.trim() !== "";
            },
          );
          let minRatio = 21;
          let worst = "";
          for (const el of targets) {
            const fg = parseRgb(getComputedStyle(el).color);
            if (fg === null) continue;
            const bg = effectiveBg(el);
            const r = ratio(fg, bg);
            if (r < minRatio) {
              minRatio = r;
              worst = `${el.tagName}.${el.className.slice(0, 30)} (${r.toFixed(2)}:1)`;
            }
          }
          return { count: targets.length, minRatio: Number(minRatio.toFixed(2)), worst };
        });
        check(
          `CONTRAST_${label}`,
          report.count > 0 && report.minRatio >= 4.5,
          `elements=${String(report.count)}, minContrast=${String(report.minRatio)}:1 (worst: ${report.worst})`,
        );
      };

      await checkContrastOnPage("PATIENT_LIGHT");
      await page.getByRole("button", { name: /夜の表示（藍の闇）/u }).click();
      await checkContrastOnPage("PATIENT_DARK");
      await page.getByRole("button", { name: /昼の表示（藍の紙）/u }).click();

      // 3. CDP Color Vision Deficiency (Protanopia / Deuteranopia / Tritanopia) audit on Clinician Diagrams & Support
      await page.setViewportSize({ width: 1280, height: 860 });
      await page.getByRole("button", { name: "医療者・支援者向け" }).click();
      await page.getByRole("button", { name: /C-01/u }).waitFor({ state: "visible" });
      await page.getByRole("button", { name: /C-01/u }).click();
      await page.getByRole("button", { name: /スキップして見立てへ進む/u }).click();
      await page.getByRole("tab", { name: /第5層/u }).click();
      await page.getByRole("tabpanel").getByRole("button", { name: /模式図を開く/u }).click();

      for (const deficiency of ["protanopia", "deuteranopia", "tritanopia"] as const) {
        await cdp.send("Emulation.setEmulatedVisionDeficiency", { type: deficiency });
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `cvd_clinician_${deficiency}.png`),
          fullPage: false,
        });
      }
      await cdp.send("Emulation.setEmulatedVisionDeficiency", { type: "none" });
      check(
        "CDP_CVD_CAPTURE",
        true,
        `Captured protanopia, deuteranopia, tritanopia screenshots under ${SCREENSHOT_DIR}`,
      );

      // Verify SVG non-color encodings (dashed/solid strokes + text labels) exist on diagrams
      const nonColorCheck = await page.evaluate(() => {
        const svg = document.querySelector(".diagram-svg");
        const hasDash = svg?.querySelector("[stroke-dasharray]") !== null;
        const textNodes = svg?.querySelectorAll("text").length ?? 0;
        return { hasDash, textNodes };
      });
      check(
        "SVG_NON_COLOR_ENCODING",
        nonColorCheck.hasDash && nonColorCheck.textNodes >= 4,
        `hasDash=${String(nonColorCheck.hasDash)}, svgTextLabels=${String(nonColorCheck.textNodes)}`,
      );
    } finally {
      await browser.close();
    }

    console.log(`\nHarness H2 A11y & CVD Audit: ${failed === 0 ? "ALL PASS" : `${String(failed)} FAILED`}`);
    if (failed > 0) {
      process.exit(1);
    }
  } finally {
    server.kill("SIGTERM");
  }
}

void main();
