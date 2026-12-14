/**
 * 支援先。どの画面からでも 1 回の操作で開ける（ヘッダーの「支援先」）。
 * 並びと見せ方は NHS のケアカードに倣い、緊急度の重い順に、色と言葉の両方で示す:
 *   緊急（119・110。深緋の欄）→ 急ぎの相談（#7119。琥珀の欄）→ 通常の相談（囲まずに罫と余白で分ける）。
 * 119・110 は、どんなに狭い画面でも 2 行に分かれない（base.css の .support-number: white-space: nowrap; flex: none）。
 * ほかの長い番号は、狭い画面で文字を大きくしたときだけ、ハイフンの後ろで折り返す（数字の途中では切らない）。
 * 当事者側で開いたときは、119・110 の欄のすぐ下に「自分の連絡先」を置く（B-13。中身は App が当事者側の部品を渡す。
 * この画面は当事者のデータを読み込まないので、医療者版で開いても、控えた連絡先は出ない）。
 */
import { Component, useEffect, useId, useState, type ReactNode, type Ref } from "react";
import { externalLinkProps, requestPrint, telHref } from "../adapters/externalLinkAdapter.ts";
import { IconArrowDown, IconArrowLeft, IconCheck, IconExternal, IconPhone } from "./icons.tsx";
import {
  alwaysOpenFallback,
  describeAvailability,
  EMERGENCY_LINES,
  SUPPORT_SECTIONS,
  type SupportEntry,
  type SupportSection,
  type SupportSource,
} from "./supportLines.ts";
import { TelLink } from "./TelLink.tsx";

const USUAL_SECTION_ID = "support-usual";
const sectionAnchor = (section: SupportSection): string => `support-${section.id}`;

const PRINT_UNAVAILABLE = "この環境では印刷できません。番号を紙に書き写しておくと安心です。";

/** "2026-12-01" → "2026 年 12 月 1 日" */
function formatDate(isoDate: string): string {
  const [year = "", month = "", day = ""] = isoDate.split("-");
  return `${year} 年 ${String(Number(month))} 月 ${String(Number(day))} 日`;
}

const FALLBACK_ENTRY = alwaysOpenFallback();

function SupportEntryItem({ entry, now }: { readonly entry: SupportEntry; readonly now: Date }) {
  const isShortCode = entry.tel !== undefined && entry.tel.startsWith("#");
  const availability = describeAvailability(entry, now);
  const showFallback =
    availability?.state === "closed" && FALLBACK_ENTRY?.tel !== undefined && FALLBACK_ENTRY.id !== entry.id;
  return (
    <li className="support-entry">
      <div className="support-entry__head">
        <h3>{entry.name}</h3>
        {availability !== undefined ? (
          <span
            className={`support-availability support-now${availability.state === "closed" ? "" : availability.state === "open" ? " is-open" : " is-partly"}`}
          >
            {availability.state === "open" ? <IconCheck /> : null}
            <span>{availability.label}</span>
          </span>
        ) : null}
      </div>
      {showFallback ? (
        <p className="support-fallback support-now">
          <span>いまは時間外です。24 時間受け付けている{FALLBACK_ENTRY.name}につながります。</span>
          <TelLink number={FALLBACK_ENTRY.tel} label={FALLBACK_ENTRY.name} className="support-tel support-tel--small" />
        </p>
      ) : null}
      <div className="support-entry__contact">
        {entry.tel !== undefined ? <TelLink number={entry.tel} label={entry.name} className="support-tel" /> : null}
        {entry.url !== undefined ? (
          <a className="support-web" {...externalLinkProps(entry.url)}>
            <IconExternal />
            <span>{entry.linkLabel ?? entry.name}（外部サイト）</span>
          </a>
        ) : null}
      </div>
      <p className="support-hours">{entry.hours}</p>
      {isShortCode ? (
        <p className="support-shortcode-note">
          iPhone など一部の端末ではタップで発信できないことがあります。つながらないときは電話アプリで {entry.tel} と入力してください。
        </p>
      ) : null}
      {entry.notes !== undefined && entry.notes.length > 0 ? (
        <ul className="support-notes">
          {entry.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      {entry.altTels !== undefined && entry.altTels.length > 0 ? (
        <ul className="support-alt">
          {entry.altTels.map((alt) => (
            <li key={alt.tel}>
              <span>{alt.label}</span>
              <TelLink number={alt.tel} label={`${entry.name}・${alt.label}`} className="support-tel support-tel--small" />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function SupportSectionBlock({ section, now }: { readonly section: SupportSection; readonly now: Date }) {
  const titleId = useId();
  const entries = (
    <ul className="support-entries">
      {section.entries.map((entry) => (
        <SupportEntryItem key={entry.id} entry={entry} now={now} />
      ))}
    </ul>
  );
  if (section.level === "urgent") {
    return (
      <section id={sectionAnchor(section)} className="care-card care-card--urgent" aria-labelledby={titleId}>
        <div className="care-card__head">
          <span className="care-label">急ぎの相談</span>
          <h2 id={titleId}>{section.heading}</h2>
        </div>
        <div className="care-card__body">{entries}</div>
      </section>
    );
  }
  return (
    <section id={sectionAnchor(section)} className="support-section" aria-labelledby={titleId}>
      <h2 id={titleId}>{section.heading}</h2>
      {entries}
    </section>
  );
}

/** 「自分の連絡先」の受け皿。その欄に不具合があっても、欄だけを 1 行の案内に替え、窓口と番号はそのまま出す（A-7 と同じ考え）。 */
class PersonalContactsBoundary extends Component<{ readonly children: ReactNode }, { readonly failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return <p className="support-slot-failure">自分の連絡先を表示できませんでした。下の窓口と番号は、そのまま使えます。</p>;
  }
}

const UNIQUE_SOURCES: readonly SupportSource[] = (() => {
  const seen = new Map<string, SupportSource>();
  for (const entry of SUPPORT_SECTIONS.flatMap((section) => section.entries)) {
    if (!seen.has(entry.source.url)) {
      seen.set(entry.source.url, entry.source);
    }
  }
  return [...seen.values()];
})();

export interface SupportScreenProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly themeControl?: ReactNode;
  readonly onBack: () => void;
  /** 当事者側で開いたときだけ渡す「自分の連絡先」（B-13）。医療者版で開いたときは渡さない。 */
  readonly personalContacts?: ReactNode;
}

export function SupportScreen({ headingRef, themeControl, onBack, personalContacts }: SupportScreenProps) {
  const titleId = useId();
  const urgentId = useId();
  const usualId = useId();
  const sourcesId = useId();
  const [printMessage, setPrintMessage] = useState("");
  const [now, setNow] = useState(() => new Date());

  // 開いたままでも札が古くならないよう、1 分ごとに時計を読み直す（外部通信なし）。
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  return (
    <section className="support" aria-labelledby={titleId}>
      <div className="page-head">
        <div className="support-top-bar">
          <button type="button" className="support-quick-back" onClick={onBack}>
            <IconArrowLeft />
            <span>前の画面へ戻る</span>
          </button>
          {themeControl}
        </div>
        <h1 id={titleId} ref={headingRef} tabIndex={-1}>
          支援先
        </h1>
        <p className="lead">いまの状況に近いところから、電話やチャットで相談できます。</p>
      </div>
      <section className="care-card care-card--emergency" aria-labelledby={urgentId}>
        <div className="care-card__head">
          <span className="care-label">緊急</span>
          <h2 id={urgentId}>いますぐ危ないとき</h2>
        </div>
        <div className="care-card__body">
          <ul className="support-list">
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
          </ul>
        </div>
      </section>
      {personalContacts !== undefined ? <PersonalContactsBoundary>{personalContacts}</PersonalContactsBoundary> : null}
      <nav className="support-index" aria-label="ほかの相談先">
        <p className="support-index__title" aria-hidden="true">
          ほかの相談先
        </p>
        <ul>
          {SUPPORT_SECTIONS.map((section) => (
            <li key={section.id}>
              <a href={`#${sectionAnchor(section)}`}>
                <IconArrowDown />
                {section.shortLabel}
              </a>
            </li>
          ))}
          <li>
            <a href={`#${USUAL_SECTION_ID}`}>
              <IconArrowDown />
              いつもの相談
            </a>
          </li>
        </ul>
      </nav>
      {SUPPORT_SECTIONS.map((section) => (
        <SupportSectionBlock key={section.id} section={section} now={now} />
      ))}
      <section id={USUAL_SECTION_ID} className="support-section" aria-labelledby={usualId}>
        <h2 id={usualId}>いつもの相談</h2>
        <ul className="support-plain">
          <li>主治医や、かかりつけの医療機関に連絡する</li>
          <li>家族や信頼できる人に、そばにいてもらう</li>
        </ul>
      </section>
      <section className="support-sources" aria-labelledby={sourcesId}>
        <h2 id={sourcesId}>出典と確認日</h2>
        <p>
          番号と受付時間は、各窓口の公式ページで確認しました（確認した日は出典ごとに書いています）。変わることがあるため、つながらないときは出典のページで確かめてください。
        </p>
        <p>「いま受付中」の札は、この端末の時計から出した目安です。祝日や臨時のお休みは反映していません。</p>
        <ul className="support-source-list">
          {UNIQUE_SOURCES.map((source) => (
            <li key={source.url}>
              <a {...externalLinkProps(source.url)}>{source.title}（外部サイト）</a>
              <span className="support-source-date">{formatDate(source.checkedOn)} 確認</span>
            </li>
          ))}
        </ul>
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
