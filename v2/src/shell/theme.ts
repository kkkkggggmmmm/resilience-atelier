/**
 * 昼（「藍の紙」）／夜（「藍の闇」）の表示切替ユーティリティ。
 * - base.css の :root[data-theme="dark"] および :root:not([data-theme="light"]) と連動する。
 * - 表示設定のみを localStorage へ任意保存し、医療者版コード（src/clinician/**）からは一切読み込まない。
 */

export type ThemeChoice = "system" | "light" | "dark";

const THEME_STORAGE_KEY = "atelier-v2-theme";

export function readStoredTheme(): ThemeChoice {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") {
      return raw;
    }
  } catch {
    // プライベートブラウズやストレージ無効環境では OS 設定に委ねる
  }
  return "system";
}

export function detectSystemDark(): boolean {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function resolveEffectiveDark(choice: ThemeChoice): boolean {
  if (choice === "dark") {
    return true;
  }
  if (choice === "light") {
    return false;
  }
  return detectSystemDark();
}

export function applyThemeChoice(choice: ThemeChoice): void {
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    if (choice === "system") {
      delete root.dataset["theme"];
    } else {
      root.dataset["theme"] = choice;
    }
  }
  try {
    if (choice === "system") {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, choice);
    }
  } catch {
    // ignore storage failures cleanly
  }
}
