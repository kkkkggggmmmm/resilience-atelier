/**
 * 読み込みの失敗や画面の不具合で、画面が真っ白にならないための受け皿（エラーバウンダリ・A-7）。
 * - 通信が切れた瞬間に部品を取りに行けなかったとき、新しい版に切り替わった直後などに働く。
 * - 失敗しても「画面を読み込めませんでした」と、もう一度読み込むボタン、電話番号つきの支援先を必ず出す。
 *   この部品と番号は最初の読み込みに含まれ、ほかの部品を待たない。
 * - 何が起きたかは端末の外へ送らない（記録や入力を含みうるため）。
 */
import { Component, useEffect, useId, useRef, type ReactNode } from "react";
import { telHref } from "../adapters/externalLinkAdapter.ts";
import { IconPhone } from "./icons.tsx";
import { alwaysOpenFallback, EMERGENCY_LINES } from "./supportLines.ts";

export interface AppErrorBoundaryProps {
  readonly children?: ReactNode;
  /** 「もう一度読み込む」（ふつうはページの読み込み直し） */
  readonly onRetry: () => void;
  /** 「支援先を開く」。アプリの外枠ごと失敗したときは渡さない（番号だけを出す） */
  readonly onOpenSupport?: () => void;
}

interface AppErrorBoundaryState {
  readonly failed: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return <LoadFailureNotice onRetry={this.props.onRetry} {...(this.props.onOpenSupport === undefined ? {} : { onOpenSupport: this.props.onOpenSupport })} />;
  }
}

function LoadFailureNotice({ onRetry, onOpenSupport }: { readonly onRetry: () => void; readonly onOpenSupport?: () => void }) {
  const titleId = useId();
  const linesId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fallback = alwaysOpenFallback();
  const fallbackHref = fallback?.tel === undefined ? undefined : telHref(fallback.tel);

  // 出たことに気づけるよう、見出しへ移る（読み上げソフトでも、ここから読まれる）
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section className="load-failure" aria-labelledby={titleId}>
      <h1 id={titleId} ref={headingRef} tabIndex={-1}>
        画面を読み込めませんでした
      </h1>
      <p>通信が切れたか、新しい版に切り替わった直後かもしれません。この端末に保存した記録は、そのまま残っています。</p>
      <div className="load-failure__actions">
        <button type="button" className="load-failure__button" onClick={onRetry}>
          もう一度読み込む
        </button>
        {onOpenSupport !== undefined ? (
          <button type="button" className="load-failure__button" onClick={onOpenSupport}>
            支援先を開く
          </button>
        ) : null}
      </div>
      <h2 id={linesId}>いま危ないときは</h2>
      <ul className="support-list" aria-labelledby={linesId}>
        {EMERGENCY_LINES.map(({ number, label }) => {
          const href = telHref(number);
          return (
            <li className="support-line" key={number}>
              <span className="support-label">{label}</span>
              {href.ok ? (
                <a className="support-number" href={href.value} aria-label={`${number} に電話する（${label}）`}>
                  <IconPhone />
                  {number}
                </a>
              ) : (
                <span className="support-number">{number}</span>
              )}
            </li>
          );
        })}
        {fallback?.tel !== undefined ? (
          <li className="support-line">
            <span className="support-label">
              {fallback.name}（{fallback.hours}）
            </span>
            {fallbackHref?.ok === true ? (
              <a className="support-number" href={fallbackHref.value} aria-label={`${fallback.tel} に電話する（${fallback.name}）`}>
                <IconPhone />
                {fallback.tel}
              </a>
            ) : (
              <span className="support-number">{fallback.tel}</span>
            )}
          </li>
        ) : null}
      </ul>
    </section>
  );
}
