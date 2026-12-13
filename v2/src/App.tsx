/**
 * レジリエンス・アトリエ v2 メインシェル。
 * - ヘッダー: どの画面からでも 1 回で開ける「支援先」（キーボードでも最初に届く位置）と、
 *   当事者向け／医療者・支援者向けの 1 タップ切替。
 * - 昼（「藍の紙」）／夜（「藍の闇」）の手動切替を静かな補助バーに配置し、深夜の眩しさを防ぐ。
 * - 依存ゼロのハッシュ履歴ルーティングで、ブラウザ戻る／スワイプ戻る・症例ディープリンクに対応。
 * - 2 つの版は表示を切り替えるだけで、データは一切つながない。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { isOffline, watchOnlineStatus } from "./adapters/pwaAdapter.ts";
import type { StudyStep } from "./clinician/views/CaseStudyView.tsx";
import type { SyntheticCaseId } from "./clinician/model/types.ts";
import type { PatientSpace } from "./patient/model/types.ts";
import { AppErrorBoundary } from "./shell/AppErrorBoundary.tsx";
import { ClinicianHome, PatientHome } from "./shell/HomeScreens.tsx";
import { IconInfo, IconMoon, IconPhone, IconSun } from "./shell/icons.tsx";
import {
  DEFAULT_ROUTE,
  isSupportSectionAnchor,
  parseRouteHash,
  pushRouteHash,
  type AppPage,
  type AppRoute,
  type AppView,
} from "./shell/navigation.ts";
import { SupportScreen } from "./shell/SupportScreen.tsx";
import { applyThemeChoice, readStoredTheme, resolveEffectiveDark, type ThemeChoice } from "./shell/theme.ts";
import { subscribeUpdateReady } from "./shell/updateNotice.ts";

function readInitialRoute(): AppRoute {
  if (typeof window === "undefined") {
    return DEFAULT_ROUTE;
  }
  return parseRouteHash(window.location.hash) ?? DEFAULT_ROUTE;
}

/** 受け皿の「もう一度読み込む」。新しい版に切り替わった直後でも、読み込み直せば部品がそろう。 */
function reloadPage(): void {
  window.location.reload();
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(readInitialRoute);
  const [offline, setOffline] = useState<boolean>(() => isOffline());
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => readStoredTheme());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusPending = useRef(false);
  const routeRef = useRef(route);
  routeRef.current = route;

  const effectiveDark = resolveEffectiveDark(themeChoice);

  useEffect(() => watchOnlineStatus(setOffline), []);

  // 新しい版が待っているときは知らせ、本人が「更新する」を押したときだけ切り替える（A-7）
  const [applyUpdate, setApplyUpdate] = useState<(() => void) | undefined>(undefined);
  useEffect(
    () =>
      subscribeUpdateReady((apply) => {
        setApplyUpdate(() => apply);
      }),
    [],
  );

  useEffect(() => {
    applyThemeChoice(themeChoice);
  }, [themeChoice]);

  useEffect(() => {
    const onHashOrPop = (): void => {
      if (isSupportSectionAnchor(window.location.hash)) {
        return;
      }
      const parsed = parseRouteHash(window.location.hash, routeRef.current.view);
      if (parsed === undefined) {
        return;
      }
      setRoute(parsed);
    };
    window.addEventListener("popstate", onHashOrPop);
    window.addEventListener("hashchange", onHashOrPop);
    return () => {
      window.removeEventListener("popstate", onHashOrPop);
      window.removeEventListener("hashchange", onHashOrPop);
    };
  }, []);

  useEffect(() => {
    const label =
      route.page === "support"
        ? "支援先"
        : route.view === "clinician"
          ? route.caseId !== undefined
            ? `${route.caseId} — 医療者・支援者向け`
            : "医療者・支援者向け"
          : route.space === "studio"
            ? "今日のスタジオ — 当事者向け"
            : route.space === "shelf"
              ? "アトリエの棚 — 当事者向け"
              : "当事者向け";
    document.title = `${label} — レジリエンス・アトリエ（開発版）`;
  }, [route]);

  // 画面が変わったら、新しい画面を先頭から見せ、見出しへフォーカスを移す（読み上げ環境で、どこに来たか分かるように）。
  useEffect(() => {
    if (!focusPending.current) {
      return;
    }
    focusPending.current = false;
    const scroller = document.scrollingElement ?? document.documentElement;
    scroller.scrollTop = 0;
    const heading = headingRef.current;
    if (heading === null) {
      return;
    }
    heading.focus({ preventScroll: true });
    const below = heading.getBoundingClientRect().bottom - window.innerHeight;
    if (below > 0) {
      scroller.scrollTop += below + 16;
    }
  }, [route.view, route.page]);

  const navigate = useCallback((next: AppRoute, moveFocus: boolean): void => {
    if (moveFocus) {
      focusPending.current = true;
    }
    setRoute(next);
    pushRouteHash(next);
  }, []);

  const go = (nextView: AppView, nextPage: AppPage): void => {
    const current = routeRef.current;
    if (nextView === current.view && nextPage === current.page && current.moduleId === undefined && current.caseId === undefined) {
      return;
    }
    navigate(
      {
        view: nextView,
        page: nextPage,
        space: nextView === "patient" ? current.space : "pocket",
      },
      true,
    );
  };

  const handlePatientRouteChange = useCallback(
    (space: PatientSpace, moduleId?: string) => {
      const next: AppRoute = {
        view: "patient",
        page: "home",
        space,
        ...(moduleId === undefined ? {} : { moduleId }),
      };
      setRoute(next);
      pushRouteHash(next);
    },
    [],
  );

  const handleClinicianRouteChange = useCallback((caseId: SyntheticCaseId | undefined, step?: StudyStep) => {
    const next: AppRoute = {
      view: "clinician",
      page: "home",
      space: "pocket",
      ...(caseId === undefined ? {} : { caseId }),
      ...(caseId !== undefined && step !== undefined ? { step } : {}),
    };
    setRoute(next);
    pushRouteHash(next);
  }, []);

  const toggleDayNight = (): void => {
    setThemeChoice(effectiveDark ? "light" : "dark");
  };

  const { view, page } = route;

  return (
    <div className="app" data-view={view}>
      <a className="skip-link" href="#main">
        本文へ移動
      </a>
      <header className="app-header">
        <p className="brand">
          <span className="brand-mark">
            レジリエンス・
            <wbr />
            アトリエ
          </span>
          <span className="brand-tag">開発版</span>
        </p>
        <button
          type="button"
          className="support-button"
          aria-current={page === "support" ? "page" : undefined}
          onClick={() => {
            go(view, "support");
          }}
        >
          <IconPhone />
          支援先
        </button>
        <div className="view-switch" role="group" aria-label="表示する版">
          <button
            type="button"
            aria-pressed={view === "patient"}
            onClick={() => {
              go("patient", "home");
            }}
          >
            当事者向け
          </button>
          <button
            type="button"
            aria-pressed={view === "clinician"}
            onClick={() => {
              go("clinician", "home");
            }}
          >
            医療者・
            <wbr />
            支援者向け
          </button>
        </div>
      </header>
      {view === "clinician" && page === "home" ? (
        <div className="domain-sign" role="note">
          <p>
            <IconInfo />
            医療者・支援者向けの検討教材です。
          </p>
          <button
            type="button"
            onClick={() => {
              go("patient", "home");
            }}
          >
            当事者用の画面へ戻る
          </button>
        </div>
      ) : null}
      {offline ? (
        <div className="offline-banner" role="status">
          <p>
            {view === "clinician"
              ? "オフラインで開いています（10 症例・模式図・固定ディベート・支援先はそのまま使えます）。"
              : "オフラインで開いています（ポケット・支援先・保存記録はそのまま使えます）。"}
          </p>
        </div>
      ) : null}
      {applyUpdate !== undefined ? (
        <div className="update-banner" role="status">
          <p>新しい版があります。更新すると、ページを読み込み直します（この端末の記録は、そのまま残ります）。</p>
          <button
            type="button"
            onClick={() => {
              applyUpdate();
            }}
          >
            更新する
          </button>
        </div>
      ) : null}
      <main id="main" className="app-main">
        {/* 部品の読み込みに失敗しても、ヘッダーの「支援先」と番号を残す（A-7）。表示する版や画面を移ると、受け皿は作り直す */}
        <AppErrorBoundary
          key={`${view}:${page}`}
          onRetry={reloadPage}
          onOpenSupport={() => {
            go(view, "support");
          }}
        >
          {(() => {
            const themeControl = (
              <button
                type="button"
                className="theme-toggle-btn"
                aria-pressed={effectiveDark}
                aria-label={effectiveDark ? "昼の表示（藍の紙）" : "夜の表示（藍の闇）"}
                onClick={toggleDayNight}
              >
                {effectiveDark ? <IconSun /> : <IconMoon />}
                <span>{effectiveDark ? "藍の紙" : "藍の闇"}</span>
              </button>
            );
            if (page === "support") {
              return (
                <SupportScreen
                  headingRef={headingRef}
                  themeControl={themeControl}
                  onBack={() => {
                    go(view, "home");
                  }}
                />
              );
            }
            if (view === "clinician") {
              return (
                <ClinicianHome
                  headingRef={headingRef}
                  themeControl={themeControl}
                  routeCaseId={route.caseId}
                  routeStep={route.step}
                  onClinicianRouteChange={handleClinicianRouteChange}
                />
              );
            }
            return (
              <PatientHome
                headingRef={headingRef}
                themeControl={themeControl}
                onOpenSupport={() => {
                  go("patient", "support");
                }}
                routeSpace={route.space}
                routeModuleId={route.moduleId}
                onPatientRouteChange={handlePatientRouteChange}
              />
            );
          })()}
        </AppErrorBoundary>
      </main>
    </div>
  );
}
