/**
 * 支援先。どの画面からでも 1 回の操作で開ける（ヘッダーの「支援先」）。
 * 並びと見せ方は NHS のケアカードに倣い、緊急度の重い順に、色と言葉の両方で示す:
 *   緊急（119・110。深緋の欄）→ 急ぎの相談（#7119。琥珀の欄）→ 通常の相談（囲まずに罫と余白で分ける）。
 * 119・110 は、どんなに狭い画面でも 2 行に分かれない（base.css の .support-number: white-space: nowrap; flex: none）。
 * ほかの長い番号は、狭い画面で文字を大きくしたときだけ、ハイフンの後ろで折り返す（数字の途中では切らない）。
 */
import { Fragment, useId, useState, type ReactNode, type Ref } from "react";
import { externalLinkProps, requestPrint, telHref } from "../adapters/externalLinkAdapter.ts";
import { IconArrowDown, IconArrowLeft, IconCheck, IconExternal, IconPhone } from "./icons.tsx";
import { SUPPORT_SECTIONS, SUPPORT_VERIFIED_ON, type SupportEntry, type SupportSection, type SupportSource } from "./supportLines.ts";

const EMERGENCY_LINES = [
  { number: "119", label: "救急車・火事" },
  { number: "110", label: "警察（事件・事故・暴力）" },
] as const;

const USUAL_SECTION_ID = "support-usual";
const sectionAnchor = (section: SupportSection): string => `support-${section.id}`;

const PRINT_UNAVAILABLE = "この環境では印刷できません。番号を紙に書き写しておくと安心です。";

/** "2026-12-01" → "2026 年 12 月 1 日" */
function formatDate(isoDate: string): string {
  const [year = "", month = "", day = ""] = isoDate.split("-");
  return `${year} 年 ${String(Number(month))} 月 ${String(Number(day))} 日`;
}

/** 端末のローカル時計のみから受付状況の目安を判定する（外部通信・位置情報なし）。 */
function describeLocalAvailability(entry: SupportEntry, now: Date): { readonly openNow: boolean; readonly label: string } | undefined {
  if (entry.id === "inochi-sos" || entry.id === "yorisoi" || entry.id === "anata-no-ibasho") {
    return { openNow: true, label: "いま受付中（24 時間）" };
  }
  const hour = now.getHours();
  if (entry.id === "dv-plus") {
    const chatOpen = hour >= 12 && hour < 22;
    return {
      openNow: true,
      label: chatOpen ? "電話・チャットともいま受付中" : "電話はいま受付中（24 時間・チャットは 12〜22 時）",
    };
  }
  if (entry.id === "inochi-no-denwa") {
    const day = now.getDate();
    const isTenthMarathon = (day === 10 && hour >= 8) || (day === 11 && hour < 8);
    const open = isTenthMarathon || (hour >= 16 && hour < 21);
    return {
      openNow: open,
      label: open ? "いま受付中（16〜21 時）" : "受付時間外（16〜21 時・上の 24 時間窓口が利用可）",
    };
  }
  return undefined;
}

/** 番号を、ハイフンの後ろでだけ折り返せる形で表示する。 */
function PhoneDigits({ value }: { readonly value: string }) {
  return value.split("-").map((part, index) => (
    <Fragment key={`${String(index)}:${part}`}>
      {index > 0 ? (
        <>
          -<wbr />
        </>
      ) : null}
      {part}
    </Fragment>
  ));
}

function TelLink({ number, label, className }: { readonly number: string; readonly label: string; readonly className: string }) {
  const href = telHref(number);
  if (!href.ok) {
    return (
      <span className={className}>
        <PhoneDigits value={number} />
      </span>
    );
  }
  return (
    <a className={className} href={href.value} aria-label={`${number} に電話する（${label}）`}>
      <IconPhone />
      <span>
        <PhoneDigits value={number} />
      </span>
    </a>
  );
}

function SupportEntryItem({ entry, now }: { readonly entry: SupportEntry; readonly now: Date }) {
  const isShortCode = entry.tel !== undefined && entry.tel.startsWith("#");
  const availability = describeLocalAvailability(entry, now);
  return (
    <li className="support-entry">
      <div className="support-entry__head">
        <h3>{entry.name}</h3>
        {availability !== undefined ? (
          <span className={availability.openNow ? "support-availability is-open" : "support-availability"}>
            {availability.openNow ? <IconCheck /> : null}
            <span>{availability.label}</span>
          </span>
        ) : null}
      </div>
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
}

export function SupportScreen({ headingRef, themeControl, onBack }: SupportScreenProps) {
  const titleId = useId();
  const urgentId = useId();
  const usualId = useId();
  const sourcesId = useId();
  const [printMessage, setPrintMessage] = useState("");
  const [now] = useState(() => new Date());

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
          番号と受付時間は {formatDate(SUPPORT_VERIFIED_ON)}{" "}
          に、各窓口の公式ページで確認しました。変わることがあるため、つながらないときは出典のページで確かめてください。
        </p>
        <ul className="support-source-list">
          {UNIQUE_SOURCES.map((source) => (
            <li key={source.url}>
              <a {...externalLinkProps(source.url)}>{source.title}（外部サイト）</a>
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
