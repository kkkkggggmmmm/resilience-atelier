/**
 * 依存ゼロのハッシュ・履歴ルーティング。
 * - 当事者版（#pocket / #studio / #studio/<moduleId> / #shelf）、支援先（#support）、
 *   医療者版（#clinician / #clinician/<caseId> / #clinician/<caseId>/<step>）を双方向同期する。
 * - 支援先ページ内目次（#support-unsure-emergency 等）はページ内アンカーとして扱い、遷移を上書きしない。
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
