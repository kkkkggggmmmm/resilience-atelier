/**
 * Phase 1 の最小シェル。
 * - ヘッダー: どの画面からでも 1 回で開ける「支援先」（キーボードでも最初に届く位置）と、
 *   当事者向け／医療者・支援者向けの 1 タップ切替。
 * - 医療者向けの画面の上部には、穏やかな領域標識と「当事者用の画面へ戻る」を常に出す。
 * - 2 つの版は表示を切り替えるだけで、データは一切つながない（保存も履歴も持たない）。
 */
import { useEffect, useRef, useState } from "react";
import { isOffline, watchOnlineStatus } from "./adapters/pwaAdapter.ts";
import { ClinicianHome, PatientHome } from "./shell/HomeScreens.tsx";
import { IconInfo, IconPhone } from "./shell/icons.tsx";
import { SupportScreen } from "./shell/SupportScreen.tsx";

type View = "patient" | "clinician";
type Page = "home" | "support";

export function App() {
  const [view, setView] = useState<View>("patient");
  const [page, setPage] = useState<Page>("home");
  const [offline, setOffline] = useState<boolean>(() => isOffline());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusPending = useRef(false);

  useEffect(() => watchOnlineStatus(setOffline), []);

  useEffect(() => {
    const label = page === "support" ? "支援先" : view === "clinician" ? "医療者・支援者向け" : "当事者向け";
    document.title = `${label} — レジリエンス・アトリエ（開発版）`;
  }, [view, page]);

  // 画面が変わったら、新しい画面を先頭から見せ、見出しへフォーカスを移す（読み上げ環境で、どこに来たか分かるように）。
  // 先頭へ戻してからスクロールなしでフォーカスするので、上に固定したヘッダーの下に見出しが隠れない。
  // 文字を大きくして見出しが画面の下にはみ出すときだけ、見出しが見えるところまで少し送る。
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
  }, [view, page]);

  const go = (nextView: View, nextPage: Page): void => {
    if (nextView === view && nextPage === page) {
      return;
    }
    focusPending.current = true;
    setView(nextView);
    setPage(nextPage);
  };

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
          <p>オフラインで開いています（ポケット・支援先・保存記録はそのまま使えます）。</p>
        </div>
      ) : null}
      <main id="main" className="app-main">
        {page === "support" ? (
          <SupportScreen
            headingRef={headingRef}
            onBack={() => {
              go(view, "home");
            }}
          />
        ) : view === "clinician" ? (
          <ClinicianHome headingRef={headingRef} />
        ) : (
          <PatientHome
            headingRef={headingRef}
            onOpenSupport={() => {
              go("patient", "support");
            }}
          />
        )}
      </main>
    </div>
  );
}
