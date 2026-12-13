/**
 * 依存ゼロのハッシュ・履歴ルーティング。
 * - 当事者版（#pocket / #studio / #studio/<moduleId> / #shelf）、支援先（#support）、
 *   医療者版（#clinician / #clinician/<caseId> / #clinician/<caseId>/<step>）を双方向同期する。
 * - 支援先ページ内目次（#support-unsure-emergency 等）と「本文へ移動」（#main）はページ内アンカーとして扱い、遷移を上書きしない。
 * - 知らないアドレス・ない教材・ない症例・ない段は、出せる画面に置き換え、見つからなかったことを知らせる（C-3）。
 */
import type { StudyStep } from "../clinician/views/CaseStudyView.tsx";
import type { SyntheticCaseId } from "../clinician/model/types.ts";
import type { PatientSpace } from "../patient/model/types.ts";

export type AppView = "patient" | "clinician";
export type AppPage = "home" | "support";

export interface AppRoute {
  readonly view: AppView;
  readonly page: AppPage;
  readonly space: PatientSpace;
  readonly moduleId?: string;
  readonly caseId?: SyntheticCaseId;
  readonly step?: StudyStep;
}

const VALID_CASE_IDS = new Set<string>(["C-01", "C-02", "C-03", "C-04", "C-05", "C-06", "C-07", "C-08", "C-09", "C-10"]);
const VALID_STEPS = new Set<string>(["brief", "self-check", "lenses", "conference", "intervention"]);

export const DEFAULT_ROUTE: AppRoute = {
  view: "patient",
  page: "home",
  space: "pocket",
};

export function isSupportSectionAnchor(hash: string): boolean {
  return hash.startsWith("#support-");
}

/** ページ内の目印（画面の切り替えではない）。「本文へ移動」の #main と、支援先の目次 */
export function isInPageAnchor(hash: string): boolean {
  return hash === "#main" || isSupportSectionAnchor(hash);
}

export function parseRouteHash(hash: string, currentView: AppView = "patient"): AppRoute | undefined {
  const cleaned = hash.replace(/^#\/?/u, "").trim();
  if (cleaned === "" || cleaned === "pocket") {
    return { view: "patient", page: "home", space: "pocket" };
  }
  if (cleaned === "support") {
    return { view: currentView, page: "support", space: "pocket" };
  }
  if (cleaned.startsWith("support-")) {
    return undefined;
  }
  if (cleaned === "shelf") {
    return { view: "patient", page: "home", space: "shelf" };
  }
  if (cleaned === "studio") {
    return { view: "patient", page: "home", space: "studio" };
  }
  if (cleaned.startsWith("studio/")) {
    let modId: string;
    try {
      modId = decodeURIComponent(cleaned.slice("studio/".length)).trim();
    } catch {
      // 壊れたアドレス（例：#studio/%）は、スタジオの一覧へ戻す（例外で画面を真っ白にしない・A-7）
      modId = "";
    }
    return {
      view: "patient",
      page: "home",
      space: "studio",
      ...(modId !== "" ? { moduleId: modId } : {}),
    };
  }
  if (cleaned === "clinician") {
    return { view: "clinician", page: "home", space: "pocket" };
  }
  if (cleaned.startsWith("clinician/")) {
    const parts = cleaned.slice("clinician/".length).split("/");
    const rawCase = parts[0]?.trim() ?? "";
    const rawStep = parts[1]?.trim() ?? "";
    const caseId = VALID_CASE_IDS.has(rawCase) ? (rawCase as SyntheticCaseId) : undefined;
    const step = VALID_STEPS.has(rawStep) ? (rawStep as StudyStep) : undefined;
    return {
      view: "clinician",
      page: "home",
      space: "pocket",
      ...(caseId !== undefined ? { caseId } : {}),
      ...(caseId !== undefined && step !== undefined ? { step } : {}),
    };
  }
  return undefined;
}

/** 同じ画面を指しているか（版・ページ・空間・教材・症例・段がすべて同じ） */
export function isSameRoute(a: AppRoute, b: AppRoute): boolean {
  return (
    a.view === b.view &&
    a.page === b.page &&
    a.space === b.space &&
    a.moduleId === b.moduleId &&
    a.caseId === b.caseId &&
    a.step === b.step
  );
}

/** アドレスのうち、見つからなかったもの（C-3） */
export type RouteNotFound = "page" | "module" | "case" | "step";

export interface ResolvedRoute {
  /** 出す画面（見つからなかった部分は、いちばん近い画面に置き換えたもの） */
  readonly route: AppRoute;
  /** 見つからなかったもの。すべて見つかったときは undefined */
  readonly notFound?: RouteNotFound;
}

/**
 * アドレスを読み、出す画面と、見つからなかったものを返す（C-3）。
 * - ページ内の目印（#main・#support-…）は画面の切り替えではないので undefined を返す。
 * - 知らないアドレスは、はじめの画面（今すぐポケット）。ない教材はスタジオの一覧、ない症例は症例の一覧、ない段は症例の最初の段。
 */
export function resolveRouteHash(
  hash: string,
  currentView: AppView,
  isKnownModuleId: (moduleId: string) => boolean,
): ResolvedRoute | undefined {
  if (isInPageAnchor(hash)) {
    return undefined;
  }
  const route = parseRouteHash(hash, currentView);
  if (route === undefined) {
    return { route: DEFAULT_ROUTE, notFound: "page" };
  }
  const cleaned = hash.replace(/^#\/?/u, "").trim();
  if (cleaned.startsWith("studio/") && cleaned.length > "studio/".length) {
    if (route.moduleId === undefined || !isKnownModuleId(route.moduleId)) {
      return { route: { view: "patient", page: "home", space: "studio" }, notFound: "module" };
    }
  }
  if (cleaned.startsWith("clinician/")) {
    const [rawCase = "", rawStep = "", ...rest] = cleaned
      .slice("clinician/".length)
      .split("/")
      .map((part) => part.trim());
    if (rawCase !== "" && route.caseId === undefined) {
      return { route, notFound: "case" };
    }
    if ((rawStep !== "" && route.step === undefined) || rest.some((part) => part !== "")) {
      return { route, notFound: "step" };
    }
  }
  return { route };
}

export function formatRouteHash(route: AppRoute): string {
  if (route.page === "support") {
    return "#support";
  }
  if (route.view === "clinician") {
    if (route.caseId !== undefined) {
      return route.step !== undefined && route.step !== "brief"
        ? `#clinician/${route.caseId}/${route.step}`
        : `#clinician/${route.caseId}`;
    }
    return "#clinician";
  }
  if (route.space === "studio") {
    return route.moduleId !== undefined ? `#studio/${encodeURIComponent(route.moduleId)}` : "#studio";
  }
  if (route.space === "shelf") {
    return "#shelf";
  }
  return "#pocket";
}

/** いま出している画面のアドレスに書き換える（履歴は増やさない。見つからなかったアドレスへ「戻る」で帰らないように） */
export function replaceRouteHash(route: AppRoute): void {
  const nextHash = formatRouteHash(route);
  if (typeof window === "undefined" || window.location.hash === nextHash) {
    return;
  }
  try {
    window.history.replaceState(null, "", nextHash);
  } catch {
    // テスト環境等で replaceState が制限された場合は無害に無視
  }
}

export function pushRouteHash(route: AppRoute): void {
  const nextHash = formatRouteHash(route);
  if (typeof window === "undefined" || window.location.hash === nextHash) {
    return;
  }
  try {
    window.history.pushState(null, "", nextHash);
  } catch {
    // テスト環境等で pushState が制限された場合は無害に無視
  }
}
