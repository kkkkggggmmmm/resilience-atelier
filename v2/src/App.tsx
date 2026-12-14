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
import { MyContactsCard } from "./patient/contacts/MyContactsCard.tsx";
import type { PatientSpace } from "./patient/model/types.ts";
import { AppErrorBoundary } from "./shell/AppErrorBoundary.tsx";
import { ClinicianHome, PatientHome } from "./shell/HomeScreens.tsx";
import { IconInfo, IconMoon, IconPhone, IconSun } from "./shell/icons.tsx";
import { PATIENT_MODULES } from "./patient/patientData.ts";
import {
  DEFAULT_ROUTE,
  isSameRoute,
  pushRouteHash,
  replaceRouteHash,
  resolveRouteHash,
  type AppPage,
  type AppRoute,
  type AppView,
  type ResolvedRoute,
  type RouteNotFound,
} from "./shell/navigation.ts";
import { SupportScreen } from "./shell/SupportScreen.tsx";
import { applyThemeChoice, readStoredTheme, resolveEffectiveDark, type ThemeChoice } from "./shell/theme.ts";
import { subscribeUpdateReady } from "./shell/updateNotice.ts";
import { useOutOfView } from "./shell/useOutOfView.ts";

const KNOWN_MODULE_IDS: ReadonlySet<string> = new Set(PATIENT_MODULES.map((mod) => mod.id));
const isKnownModuleId = (moduleId: string): boolean => KNOWN_MODULE_IDS.has(moduleId);

function readInitialRoute(): ResolvedRoute {
  if (typeof window === "undefined") {
    return { route: DEFAULT_ROUTE };
  }
  return resolveRouteHash(window.location.hash, "patient", isKnownModuleId) ?? { route: DEFAULT_ROUTE };
}

/** 見つからなかったアドレスの知らせ（C-3）。出している画面と結び付け、ほかの画面へ移ったら消す */
interface RouteNotice {
  readonly text: string;
  readonly route: AppRoute;
}

/**
 * 見つからなかったことと、代わりに何を出しているかを 1 文で言う（C-3）。
 * opening：開いたときのアドレス（はじめの画面を出す）／moving：開いているあいだに変わったアドレス（いまの画面のまま）
 */
function routeNoticeText(notFound: RouteNotFound, shown: AppRoute, when: "opening" | "moving"): string {
  switch (notFound) {
    case "module":
      return "その教材は見つかりませんでした。今日のスタジオの一覧を表示しています。";
    case "case":
      return "その症例は見つかりませんでした。症例の一覧を表示しています。";
    case "step":
      return `その段は見つかりませんでした。${shown.caseId ?? "症例"} の最初の段を表示しています。`;
    case "page":
      return when === "opening"
        ? "そのページは見つかりませんでした。はじめの画面（今すぐポケット）を表示しています。"
        : "そのページは見つかりませんでした。いまの画面のままです。";
  }
}

/** 支援先を閉じたときに戻る画面。支援先そのものから開いたときは、その版のはじめの画面。 */
function homeRouteFor(route: AppRoute): AppRoute {
  return route.page === "home" ? route : { view: route.view, page: "home", space: route.space };
}

/** 支援先を開いた場所（戻ったときに、同じ位置・同じボタンへ戻すため・B-7） */
interface ReturnPoint {
  readonly view: AppView;
  readonly scrollY: number;
  readonly opener: HTMLElement | null;
}

/** 見出しへフォーカスを移し、見出しが画面の下に隠れていれば見えるところまで送る。 */
function focusHeading(heading: HTMLHeadingElement | null, scroller: Element): void {
  if (heading === null) {
    return;
  }
  heading.focus({ preventScroll: true });
  const below = heading.getBoundingClientRect().bottom - window.innerHeight;
  if (below > 0) {
    scroller.scrollTop += below + 16;
  }
}

/** 受け皿の「もう一度読み込む」。新しい版に切り替わった直後でも、読み込み直せば部品がそろう。 */
function reloadPage(): void {
  window.location.reload();
}

export function App() {
  const [initialResolved] = useState<ResolvedRoute>(readInitialRoute);
  const initialRoute = initialResolved.route;
  const [route, setRoute] = useState<AppRoute>(initialRoute);
  const [routeNotice, setRouteNotice] = useState<RouteNotice | undefined>(() =>
    initialResolved.notFound === undefined
      ? undefined
      : { text: routeNoticeText(initialResolved.notFound, initialRoute, "opening"), route: initialRoute },
  );
  // 知らせは、その画面にいるあいだだけ出す（ほかの画面へ移ったら消す）
  if (routeNotice !== undefined && routeNotice.route !== route) {
    setRouteNotice(undefined);
  }
  // 支援先を開く前の画面。支援先を開いているあいだも、その画面は隠したまま残し、
  // 書きかけの文字・開いた教材や症例・読んでいた位置を消さない（B-7）
  const [homeRoute, setHomeRoute] = useState<AppRoute>(() => homeRouteFor(initialRoute));
  if (route.page === "home" && route !== homeRoute) {
    setHomeRoute(route);
  }
  const [offline, setOffline] = useState<boolean>(() => isOffline());
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => readStoredTheme());
  // 2 つの画面（ふだんの画面と支援先）が同時にあるので、見出しも別々に持つ
  const homeHeadingRef = useRef<HTMLHeadingElement>(null);
  const supportHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusPending = useRef(false);
  const returnPointRef = useRef<ReturnPoint | undefined>(undefined);
  const previousPageRef = useRef<AppPage>(initialRoute.page);
  const routeRef = useRef(route);
  routeRef.current = route;
  const homeRouteRef = useRef(homeRoute);
  homeRouteRef.current = homeRoute;
  // ヘッダーの「支援先」が画面から見えなくなったら、右下に小さな「支援先」を出す（B-6）
  const headerSupportRef = useRef<HTMLButtonElement>(null);
  const headerSupportOutOfView = useOutOfView(headerSupportRef);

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

  // 開いたときのアドレスが見つからなかったら、出している画面のアドレスに書き換える（「戻る」で見つからないアドレスへ帰らない）
  useEffect(() => {
    if (initialResolved.notFound !== undefined) {
      replaceRouteHash(initialResolved.route);
    }
  }, [initialResolved]);

  useEffect(() => {
    const onHashOrPop = (): void => {
      const resolved = resolveRouteHash(window.location.hash, routeRef.current.view, isKnownModuleId);
      if (resolved === undefined) {
        return;
      }
      if (resolved.notFound === undefined) {
        // ブラウザは、アドレスの # が変わると popstate と hashchange を続けて出す。同じ画面なら何もしない
        // （見つからなかったアドレスを書き換えた直後の 2 つ目の知らせで、出したばかりの一言を消さないため）
        if (!isSameRoute(resolved.route, routeRef.current)) {
          setRoute(resolved.route);
        }
        return;
      }
      // 知らないアドレスなら、いまの画面のまま。ない教材・症例・段なら、いちばん近い画面へ。どちらも一言知らせる（C-3）
      const shown = resolved.notFound === "page" ? routeRef.current : resolved.route;
      replaceRouteHash(shown);
      setRoute(shown);
      setRouteNotice({ text: routeNoticeText(resolved.notFound, shown, "moving"), route: shown });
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
  // 支援先から同じ版の画面へ戻ったときだけは、読んでいた位置と、支援先を開いたボタンへ戻す（B-7）。
  useEffect(() => {
    const previousPage = previousPageRef.current;
    previousPageRef.current = route.page;
    const scroller = document.scrollingElement ?? document.documentElement;
    const point = returnPointRef.current;
    if (previousPage === "support" && route.page === "home" && point !== undefined && point.view === route.view) {
      focusPending.current = false;
      returnPointRef.current = undefined;
      scroller.scrollTop = point.scrollY;
      const opener = point.opener;
      if (opener !== null && opener.isConnected && opener.closest("[hidden]") === null) {
        opener.focus({ preventScroll: true });
      } else {
        homeHeadingRef.current?.focus({ preventScroll: true });
      }
      return;
    }
    if (route.page === "home") {
      returnPointRef.current = undefined;
    }
    if (!focusPending.current) {
      return;
    }
    focusPending.current = false;
    scroller.scrollTop = 0;
    focusHeading(route.page === "support" ? supportHeadingRef.current : homeHeadingRef.current, scroller);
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
    if (nextPage === "support" && current.page === "support") {
      return;
    }
    if (nextPage === "support") {
      // 支援先を開く前の位置と、押したボタンを覚えておく（戻ったときに、同じところへ戻すため）
      const scroller = document.scrollingElement ?? document.documentElement;
      returnPointRef.current = {
        view: current.view,
        scrollY: scroller.scrollTop,
        opener: document.activeElement instanceof HTMLElement ? document.activeElement : null,
      };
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

  /** 支援先の「もとの画面へ戻る」：開く前の画面（教材・症例・段階まで）へそのまま戻る（B-7） */
  const backFromSupport = (): void => {
    navigate(homeRouteRef.current, true);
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

  // 見える文字は「切り替えた先」の名前なので、押した状態（aria-pressed）は付けない。
  // 読み上げの名前は見える文字から始め、何が起きるかを後ろに足す（声で操作する人が見えた言葉で押せるように）。
  const themeControl = (
    <button type="button" className="theme-toggle-btn" onClick={toggleDayNight}>
      {effectiveDark ? <IconSun /> : <IconMoon />}
      <span>{effectiveDark ? "藍の紙" : "藍の闇"}</span>
      <span className="visually-hidden">{effectiveDark ? "（昼の表示に切り替える）" : "（夜の表示に切り替える）"}</span>
    </button>
  );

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
          ref={headerSupportRef}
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
        {routeNotice !== undefined ? (
          <p className="route-notice" role="status">
            {routeNotice.text}
          </p>
        ) : null}
        {/* ふだんの画面は、支援先を開いているあいだも隠して残す（書きかけ・位置を消さない・B-7）。
            部品の読み込みに失敗しても、ヘッダーの「支援先」と番号を残す（A-7）。表示する版を移ると、受け皿は作り直す */}
        <div className="app-home" hidden={page === "support"}>
          <AppErrorBoundary
            key={`home:${homeRoute.view}`}
            onRetry={reloadPage}
            onOpenSupport={() => {
              go(homeRoute.view, "support");
            }}
          >
            {homeRoute.view === "clinician" ? (
              <ClinicianHome
                headingRef={homeHeadingRef}
                themeControl={themeControl}
                routeCaseId={homeRoute.caseId}
                routeStep={homeRoute.step}
                onClinicianRouteChange={handleClinicianRouteChange}
              />
            ) : (
              <PatientHome
                headingRef={homeHeadingRef}
                themeControl={themeControl}
                onOpenSupport={() => {
                  go("patient", "support");
                }}
                routeSpace={homeRoute.space}
                routeModuleId={homeRoute.moduleId}
                onPatientRouteChange={handlePatientRouteChange}
              />
            )}
          </AppErrorBoundary>
        </div>
        {page === "support" ? (
          <AppErrorBoundary key="support" onRetry={reloadPage}>
            {/* 自分の連絡先（B-13）は、当事者側から開いたときだけ出す。医療者版から開いた支援先には、当事者の控えを出さない */}
            <SupportScreen
              headingRef={supportHeadingRef}
              themeControl={themeControl}
              onBack={backFromSupport}
              {...(view === "clinician" ? {} : { personalContacts: <MyContactsCard /> })}
            />
          </AppErrorBoundary>
        ) : null}
      </main>
      {/* 背の低い画面などでヘッダーが見えなくなっても、どこからでも 1 手で支援先へ（B-6） */}
      {headerSupportOutOfView && page !== "support" ? (
        <button
          type="button"
          className="support-button support-button--floating"
          onClick={() => {
            go(view, "support");
          }}
        >
          <IconPhone />
          支援先
        </button>
      ) : null}
    </div>
  );
}
