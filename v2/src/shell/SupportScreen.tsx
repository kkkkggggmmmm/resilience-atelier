/**
 * 支援先。どの画面からでも 1 回の操作で開ける（ヘッダーの「支援先」）。
 * 「いますぐ危ないとき」（119・110）と「いつもの相談」を別の見出しに分ける。
 * 119・110 は、どんなに狭い画面でも 2 行に分かれない（base.css の .support-number: white-space: nowrap; flex: none）。
 */
import { useId, useState, type Ref } from "react";
import { requestPrint, telHref } from "../adapters/externalLinkAdapter.ts";

const EMERGENCY_LINES = [
  { number: "119", label: "救急車・火事" },
  { number: "110", label: "警察（事件・事故・暴力）" },
] as const;

const PRINT_UNAVAILABLE = "この環境では印刷できません。番号を紙に書き写しておくと安心です。";

export interface SupportScreenProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onBack: () => void;
}

export function SupportScreen({ headingRef, onBack }: SupportScreenProps) {
  const titleId = useId();
  const urgentId = useId();
  const usualId = useId();
  const [printMessage, setPrintMessage] = useState("");

  return (
    <section className="support" aria-labelledby={titleId}>
      <h1 id={titleId} ref={headingRef} tabIndex={-1}>
        支援先
      </h1>
      <section className="support-group support-group--urgent" aria-labelledby={urgentId}>
        <h2 id={urgentId}>いますぐ危ないとき</h2>
        <ul className="support-list">
          {EMERGENCY_LINES.map(({ number, label }) => {
            const href = telHref(number);
            return (
              <li className="support-line" key={number}>
                <span className="support-label">{label}</span>
                {href.ok ? (
                  <a className="support-number" href={href.value} aria-label={`${number} に電話する（${label}）`}>
                    {number}
                  </a>
                ) : (
                  <span className="support-number">{number}</span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="support-group" aria-labelledby={usualId}>
        <h2 id={usualId}>いつもの相談</h2>
        <ul className="support-plain">
          <li>主治医や、かかりつけの医療機関に連絡する</li>
          <li>家族や信頼できる人に、そばにいてもらう</li>
        </ul>
        <p className="support-note">公的な相談窓口の一覧は、医学レビューのあとに加えます（開発版）。</p>
      </section>
      <div className="support-actions">
        <button
          type="button"
          onClick={() => {
            setPrintMessage(requestPrint() === "requested" ? "" : PRINT_UNAVAILABLE);
          }}
        >
          この画面を印刷する
        </button>
        <button type="button" onClick={onBack}>
          もとの画面へ戻る
        </button>
      </div>
      <p className="support-status" role="status">
        {printMessage}
      </p>
    </section>
  );
}
