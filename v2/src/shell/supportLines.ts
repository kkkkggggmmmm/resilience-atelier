/**
 * 支援先に載せる公的な相談窓口（2026-12-01 に人間が選択し、番号と受付時間を各窓口の公式ページで確認）。
 * 番号や時間は変わることがあるため、窓口ごとに出典と確認日を持たせ、画面にも表示する。
 * 119・110 は SupportScreen.tsx に固定で置き、ここには載せない。医学レビューは未実施。
 *
 * 2026-12-13 の見直し: #いのちSOS は、厚生労働省のページ（24 時間 365 日）と運営団体のページ
 * （「受付時間を短縮しております 受付時間:9:00～22:30」）が食い違っていたため、短い方（運営団体）に合わせた。
 * 長めに書いて外れると、夜中に「受付中」と出てつながらない。短めに書いて外れても、かけたらつながったで済む。
 * 「いま受付中」の札は、端末の時計と下の schedule だけで決める（外部へは問い合わせない）。
 */

export interface SupportSource {
  readonly title: string;
  readonly url: string;
  /** 番号と受付時間をこの出典で確認した日（YYYY-MM-DD）。画面の「出典と確認日」に出す。 */
  readonly checkedOn: string;
}

/**
 * 受付時間の決まり。札（いま受付中・時間外）を出す窓口だけが持つ。
 * 分は、その日の 0 時からの分（9:00 なら 540）。終わりの時刻ちょうどは時間外。
 */
export type SupportSchedule =
  | { readonly kind: "always" }
  | {
      readonly kind: "daily";
      readonly openMinute: number;
      readonly closeMinute: number;
      /** 札に出す短い書き方（例: "9:00〜22:30"） */
      readonly label: string;
      /** 毎月 1 回だけ長く受け付ける窓（例: 10 日の朝 8 時から翌朝 8 時まで） */
      readonly monthlyExtended?: {
        readonly day: number;
        readonly fromMinute: number;
        readonly durationMinutes: number;
        readonly label: string;
      };
    };

/** 条件つきの別番号（例: IP 電話から、特定の県から）。 */
export interface SupportAltTel {
  readonly label: string;
  readonly tel: string;
  /** 主の番号と受付時間が違う番号（例: ナビダイヤル）だけが持つ。札の判定に使う。 */
  readonly schedule?: SupportSchedule;
  /** 札で使う短い名前（例: "ナビダイヤル（有料）"） */
  readonly shortName?: string;
}

export interface SupportEntry {
  readonly id: string;
  readonly name: string;
  /** 表示どおりの番号（ハイフンつき。tel: リンクは externalLinkAdapter の telHref で作る） */
  readonly tel?: string;
  /** チャットや一覧などのウェブページ（新しいタブで、元のページを伝えずに開く） */
  readonly url?: string;
  /** url のリンクの文言（窓口ごとに見分けられる文言にする） */
  readonly linkLabel?: string;
  /** 受付時間と費用 */
  readonly hours: string;
  readonly notes?: readonly string[];
  readonly altTels?: readonly SupportAltTel[];
  /** 主の連絡手段（tel があれば tel、なければ url）の受付時間。札を出す窓口だけが持つ。 */
  readonly schedule?: SupportSchedule;
  /** tel と url（チャット）の両方を持ち、チャットだけ受付時間が違う窓口の、チャットの受付時間。 */
  readonly chatSchedule?: SupportSchedule;
  readonly source: SupportSource;
}

export interface SupportSection {
  readonly id: string;
  readonly heading: string;
  /** 「ほかの相談先」の目次に出す短い名前 */
  readonly shortLabel: string;
  /** "urgent": 急ぎの相談（NHS のケアカードの urgent に当たる）。なければ通常の相談。 */
  readonly level?: "urgent";
  readonly entries: readonly SupportEntry[];
}

const MHLW_TEL: SupportSource = {
  title: "厚生労働省「まもろうよ こころ」電話相談",
  url: "https://www.mhlw.go.jp/mamorouyokokoro/soudan/tel/index.html",
  checkedOn: "2026-12-13",
};

const MHLW_SNS: SupportSource = {
  title: "厚生労働省「まもろうよ こころ」SNS 相談",
  url: "https://www.mhlw.go.jp/mamorouyokokoro/soudan/sns/index.html",
  checkedOn: "2026-12-13",
};

const LIFELINK_INOCHI_SOS: SupportSource = {
  title: "自殺対策支援センター ライフリンク「#いのちSOS」",
  url: "https://www.lifelink.or.jp/inochisos/",
  checkedOn: "2026-12-13",
};

const INOCHI_NO_DENWA: SupportSource = {
  title: "日本いのちの電話連盟",
  url: "https://www.inochinodenwa.org/",
  checkedOn: "2026-12-13",
};

const ALWAYS: SupportSchedule = { kind: "always" };

/** 命や身の安全が危ないときの番号。支援先の画面と、読み込みに失敗したときの受け皿の両方で使う。 */
export const EMERGENCY_LINES = [
  { number: "119", label: "救急車・火事" },
  { number: "110", label: "警察（事件・事故・暴力）" },
] as const;

/** 時間外の窓口に添える、24 時間受け付けている電話の窓口（id）。 */
export const ALWAYS_OPEN_FALLBACK_ID = "yorisoi";

export const SUPPORT_SECTIONS: readonly SupportSection[] = [
  {
    id: "unsure-emergency",
    heading: "救急車を呼ぶか迷うとき",
    shortLabel: "救急車を呼ぶか迷う",
    level: "urgent",
    entries: [
      {
        id: "fdma-7119",
        name: "救急安心センター（#7119）",
        tel: "#7119",
        hours: "受付時間は地域によって違います。",
        notes: [
          "救急車を呼ぶか、すぐ病院に行くか迷うときに、医師・看護師・救急救命士に電話で相談できます。",
          "実施していない地域があります（全国 42 地域で実施）。",
          "15 歳未満は、多くの地域で #8000（子ども医療電話相談）です。",
        ],
        source: {
          title: "消防庁 救急安心センター事業（♯7119）",
          url: "https://www.fdma.go.jp/mission/enrichment/appropriate/appropriate007.html",
          checkedOn: "2026-12-01",
        },
      },
    ],
  },
  {
    id: "mind",
    heading: "こころがつらいとき",
    shortLabel: "こころ",
    entries: [
      {
        id: "yorisoi",
        name: "よりそいホットライン",
        tel: "0120-279-338",
        hours: "24 時間・無料",
        notes: ["ガイダンスで、専門的な相談（外国語を含む）も選べます。"],
        altTels: [
          { label: "福島県から", tel: "0120-279-226" },
          { label: "050 で始まる IP 電話から", tel: "050-3655-0279" },
        ],
        schedule: ALWAYS,
        source: MHLW_TEL,
      },
      {
        id: "inochi-sos",
        name: "#いのちSOS",
        tel: "0120-061-338",
        hours: "毎日 9 時〜22 時 30 分・無料（いまは受付時間を短くしていると、運営団体のページにあります）",
        schedule: { kind: "daily", openMinute: 9 * 60, closeMinute: 22 * 60 + 30, label: "9:00〜22:30" },
        source: LIFELINK_INOCHI_SOS,
      },
    ],
  },
  {
    id: "chat",
    heading: "電話がつらいとき（チャット）",
    shortLabel: "チャット",
    entries: [
      {
        id: "anata-no-ibasho",
        name: "あなたのいばしょ",
        url: "https://talkme.jp/",
        linkLabel: "あなたのいばしょのチャットを開く",
        hours: "24 時間 365 日・無料・匿名（年齢や性別を問わず）",
        schedule: ALWAYS,
        source: MHLW_SNS,
      },
      {
        id: "mhlw-chat-list",
        name: "ほかのチャット相談",
        url: "https://www.mhlw.go.jp/mamorouyokokoro/soudan/sns/index.html",
        linkLabel: "チャット相談の一覧（厚生労働省）を開く",
        hours: "こころのほっとチャット（LINE など。毎日 7 時〜23 時 50 分、受付は 23 時まで）などが載っています。",
        source: MHLW_SNS,
      },
    ],
  },
  {
    id: "local",
    heading: "住んでいる地域の相談",
    shortLabel: "住んでいる地域",
    entries: [
      {
        id: "kokoro-dial",
        name: "こころの健康相談統一ダイヤル",
        tel: "0570-064-556",
        hours: "曜日・時間は地域によって違います。",
        notes: [
          "かけた場所の都道府県・政令指定都市の公的な相談窓口につながります。",
          "通話料がかかります（携帯電話の定額プランの無料通話は使えません）。",
          "050 で始まる IP 電話からはつながりません。",
        ],
        source: MHLW_TEL,
      },
      {
        id: "inochi-no-denwa",
        name: "いのちの電話",
        tel: "0120-783-556",
        hours: "毎日 16〜21 時・無料。毎月 10 日は朝 8 時から翌朝 8 時まで。",
        altTels: [
          {
            label: "ナビダイヤル（10〜22 時・通話料あり）",
            tel: "0570-783-556",
            shortName: "ナビダイヤル（通話料あり）",
            schedule: { kind: "daily", openMinute: 10 * 60, closeMinute: 22 * 60, label: "10〜22 時" },
          },
          { label: "IP 電話から（通話料あり）", tel: "03-6634-7830" },
        ],
        schedule: {
          kind: "daily",
          openMinute: 16 * 60,
          closeMinute: 21 * 60,
          label: "16〜21 時",
          monthlyExtended: { day: 10, fromMinute: 8 * 60, durationMinutes: 24 * 60, label: "10 日の特別受付・翌朝 8 時まで" },
        },
        source: INOCHI_NO_DENWA,
      },
    ],
  },
  {
    id: "violence",
    heading: "暴力や被害にあっているとき",
    shortLabel: "暴力・被害",
    entries: [
      {
        id: "dv-plus",
        name: "DV相談＋（プラス）",
        tel: "0120-279-889",
        url: "https://soudanplus.jp/",
        linkLabel: "DV相談＋のチャットを開く",
        hours: "電話は 24 時間。チャットは 12〜22 時（10 か国語に対応）。",
        notes: ["いますぐ警察官に来てほしいような緊急のときは、110 番へ。"],
        schedule: ALWAYS,
        chatSchedule: { kind: "daily", openMinute: 12 * 60, closeMinute: 22 * 60, label: "12〜22 時" },
        source: { title: "DV相談＋（内閣府）", url: "https://soudanplus.jp/", checkedOn: "2026-12-01" },
      },
      {
        id: "onestop-8891",
        name: "性犯罪・性暴力の相談（#8891）",
        tel: "#8891",
        hours: "最寄りのワンストップ支援センターにつながります。通話料は無料で、受付時間はセンターによって違います。",
        notes: ["一部の IP 電話からはつながりません。"],
        altTels: [{ label: "NTT ひかり電話から", tel: "0120-8891-77" }],
        source: {
          title: "内閣府 性犯罪・性暴力被害者のためのワンストップ支援センター",
          url: "https://www.gender.go.jp/policy/no_violence/seibouryoku/consult.html",
          checkedOn: "2026-12-01",
        },
      },
      {
        id: "police-9110",
        name: "警察の相談（#9110）",
        tel: "#9110",
        hours: "緊急でない相談の窓口です。受付時間は地域によって違います。",
        notes: ["事件や事故など、いますぐ危ないときは 110 番へ。"],
        source: { title: "警察庁 ご意見・ご相談", url: "https://www.npa.go.jp/goiken/index.html", checkedOn: "2026-12-01" },
      },
    ],
  },
  {
    id: "workplace",
    heading: "職場のハラスメント",
    shortLabel: "職場のハラスメント",
    entries: [
      {
        id: "labour-consult",
        name: "総合労働相談コーナー",
        url: "https://www.no-harassment.mhlw.go.jp/inquiry-counter",
        linkLabel: "職場のハラスメントの相談窓口を調べる",
        hours: "各都道府県の労働局・労働基準監督署にあり、電話でも相談できます。",
        notes: ["いつ・どこで・どんな言動があったかをメモしておくと、相談しやすくなります。"],
        source: {
          title: "厚生労働省 あかるい職場応援団 相談窓口",
          url: "https://www.no-harassment.mhlw.go.jp/inquiry-counter",
          checkedOn: "2026-12-01",
        },
      },
    ],
  },
];

/** 札の状態。open: 主の連絡手段がいま受付中／partly: 主は時間外だが別の番号やチャットの一部が受付中／closed: 時間外。 */
export interface SupportAvailability {
  readonly state: "open" | "partly" | "closed";
  readonly label: string;
}

function minuteOfDay(now: Date): number {
  return now.getHours() * 60 + now.getMinutes();
}

/** monthlyExtended の窓（例: 10 日 8:00 から 24 時間）の中にいるか。月末をまたぐ窓にも対応する。 */
function inMonthlyWindow(window: { readonly day: number; readonly fromMinute: number; readonly durationMinutes: number }, now: Date): boolean {
  const start = new Date(now.getFullYear(), now.getMonth(), window.day, 0, window.fromMinute);
  const end = new Date(start.getTime() + window.durationMinutes * 60_000);
  return now >= start && now < end;
}

function openNow(schedule: SupportSchedule, now: Date): { readonly open: boolean; readonly label: string } {
  if (schedule.kind === "always") {
    return { open: true, label: "24 時間" };
  }
  if (schedule.monthlyExtended !== undefined && inMonthlyWindow(schedule.monthlyExtended, now)) {
    return { open: true, label: schedule.monthlyExtended.label };
  }
  const minute = minuteOfDay(now);
  return { open: minute >= schedule.openMinute && minute < schedule.closeMinute, label: schedule.label };
}

/**
 * 端末の時計だけから、受付状況の目安を作る（外部通信・位置情報なし）。schedule を持たない窓口は undefined（札を出さない）。
 * 祝日や臨時の休みは分からないため、画面では「目安」として出す。
 */
export function describeAvailability(entry: SupportEntry, now: Date): SupportAvailability | undefined {
  if (entry.schedule === undefined) {
    return undefined;
  }
  const main = openNow(entry.schedule, now);
  if (entry.chatSchedule !== undefined) {
    const chat = openNow(entry.chatSchedule, now);
    if (main.open && chat.open) {
      return { state: "open", label: "電話・チャットともいま受付中" };
    }
    if (main.open) {
      return { state: "open", label: `電話はいま受付中（${main.label}）・チャットは ${chat.label}` };
    }
    if (chat.open) {
      return { state: "partly", label: `電話は時間外・チャットはいま受付中（${chat.label}）` };
    }
    return { state: "closed", label: `受付時間外（電話 ${main.label}・チャット ${chat.label}）` };
  }
  if (main.open) {
    return { state: "open", label: `いま受付中（${main.label}）` };
  }
  for (const alt of entry.altTels ?? []) {
    if (alt.schedule === undefined) {
      continue;
    }
    const altNow = openNow(alt.schedule, now);
    if (altNow.open) {
      const mainName = entry.tel !== undefined && entry.tel.startsWith("0120") ? "フリーダイヤル" : "主の番号";
      return { state: "partly", label: `${mainName}は時間外（${main.label}）・${alt.shortName ?? alt.label}はいま受付中（${altNow.label}）` };
    }
  }
  return { state: "closed", label: `受付時間外（${main.label}）` };
}

/** 時間外の窓口に添える 24 時間の電話窓口。 */
export function alwaysOpenFallback(): SupportEntry | undefined {
  return SUPPORT_SECTIONS.flatMap((section) => section.entries).find((entry) => entry.id === ALWAYS_OPEN_FALLBACK_ID);
}
