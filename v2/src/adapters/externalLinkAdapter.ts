/**
 * アプリの外へ出るリンク（電話・姉妹アプリ・印刷）。spec/SPEC-architecture-and-roadmap.md 第 2.1 節、
 * spec/SPEC-shared-ontology.md 第 5 節。
 * - 電話: 番号以外の文字（内線・一時停止・USSD の * など）を通さない tel: リンクだけを作る。
 * - 姉妹アプリ: 固定値の from=atelier と、登録済みの固定テーマ（topic）だけを載せたリンクを作る。
 *   引数に個人のデータを渡す口がないので、構造上、利用者 ID・保存文・PersonalResource は載せられない。
 */
import { SISTER_APP_REFERRER, type SisterAppRegistryEntry } from "../shared/ontology.ts";
import { err, ok, type Result } from "../shared/result.ts";
import { inspectBaseUrl, inspectDeepLink, isTopicSlug } from "../shared/validators.ts";

/** 電話番号の区切りとして読み飛ばす文字（空白・各種ハイフン・長音記号・かっこ・点）。 */
const PHONE_SEPARATORS = /[\s\-‐-―−ー().]/gu;

/**
 * 電話番号を tel: リンクにする。全角数字・ハイフン・かっこは許し、番号（3〜15 桁、先頭の + は可）と、
 * 日本の短縮ダイヤル（# と 4 桁。例: #7119）だけを通す。それ以外は Err。
 */
export function telHref(input: string): Result<string, "invalid_number"> {
  const compact = input.normalize("NFKC").replace(PHONE_SEPARATORS, "");
  if (/^\+?\d{3,15}$/u.test(compact)) {
    return ok(`tel:${compact}`);
  }
  if (/^#\d{4}$/u.test(compact)) {
    return ok(`tel:%23${compact.slice(1)}`);
  }
  return err("invalid_number");
}

export type SisterLinkFailure =
  /** 未稼働のアプリ: リンクは無効にし、参照ラベルだけを表示する */
  | "not_live"
  /** 登録されていないテーマ */
  | "unknown_topic"
  /** 登録された基準 URL が安全でない */
  | "unsafe_base_url";

/** 姉妹アプリへのリンクを作る。載るのは from=atelier と topic だけ。 */
export function sisterAppHref(app: SisterAppRegistryEntry, topicSlug: string): Result<string, SisterLinkFailure> {
  if (!isTopicSlug(topicSlug) || !app.topics.some((topic) => topic.topicSlug === topicSlug)) {
    return err("unknown_topic");
  }
  if (app.launchUrl === undefined) {
    return err("not_live");
  }
  if (inspectBaseUrl(app.launchUrl).length > 0) {
    return err("unsafe_base_url");
  }
  const url = new URL(app.launchUrl);
  url.search = new URLSearchParams({ from: SISTER_APP_REFERRER, topic: topicSlug }).toString();
  const href = url.toString();
  return inspectDeepLink(href, topicSlug).length === 0 ? ok(href) : err("unsafe_base_url");
}

export interface ExternalLinkProps {
  readonly href: string;
  readonly target: "_blank";
  readonly rel: "noopener noreferrer";
  readonly referrerPolicy: "no-referrer";
}

/** 別のサイトを新しいタブで開くときの属性。開いた先に、元のページの場所や窓口を渡さない。https のみ許可する。 */
export function externalLinkProps(href: string): ExternalLinkProps {
  let parsed: URL;
  try {
    parsed = new URL(href);
  } catch {
    throw new TypeError(`安全な https URL ではありません: ${href}`);
  }
  if (parsed.protocol !== "https:") {
    throw new TypeError(`https 以外の外部リンクは開けません: ${parsed.protocol}`);
  }
  return {
    href,
    target: "_blank",
    rel: "noopener noreferrer",
    referrerPolicy: "no-referrer",
  };
}

/** 印刷を頼む（診察で見せる一行・支援先の控えなど）。印刷できない環境では "unavailable"。 */
export function requestPrint(target: { readonly print?: () => void } = globalThis): "requested" | "unavailable" {
  const print = target.print;
  if (typeof print !== "function") {
    return "unavailable";
  }
  try {
    print.call(target);
    return "requested";
  } catch {
    return "unavailable";
  }
}
