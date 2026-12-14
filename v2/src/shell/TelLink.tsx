/**
 * 電話のリンク（支援先の窓口と、当事者が控えた「自分の連絡先」で共通）。
 * - tel: にできる番号だけをリンクにする（externalLinkAdapter.telHref）。できない番号は、文字だけを出す。
 * - 長い番号は、ハイフンの後ろ（<wbr>）でだけ折り返す。数字の途中では切らない。
 * - 電話をかけるのに通信はいらないので、オフラインでもそのまま押せる。
 */
import { Fragment } from "react";
import { telHref } from "../adapters/externalLinkAdapter.ts";
import { IconPhone } from "./icons.tsx";

/** 番号を、ハイフンの後ろでだけ折り返せる形で表示する。 */
export function PhoneDigits({ value }: { readonly value: string }) {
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

export function TelLink({ number, label, className }: { readonly number: string; readonly label: string; readonly className: string }) {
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
