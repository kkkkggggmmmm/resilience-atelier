/**
 * 支援先に載せる公的な相談窓口（2026-12-01 に人間が選択し、番号と受付時間を各窓口の公式ページで確認）。
 * 番号や時間は変わることがあるため、窓口ごとに出典を持たせ、画面にも確認日と出典を表示する。
 * 119・110 は SupportScreen.tsx に固定で置き、ここには載せない。医学レビューは未実施。
 */

/** 番号と受付時間を公式ページで確認した日。 */
export const SUPPORT_VERIFIED_ON = "2026-12-01";

export interface SupportSource {
  readonly title: string;
  readonly url: string;
}

/** 条件つきの別番号（例: IP 電話から、特定の県から）。 */
export interface SupportAltTel {
  readonly label: string;
  readonly tel: string;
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
};

const MHLW_SNS: SupportSource = {
  title: "厚生労働省「まもろうよ こころ」SNS 相談",
  url: "https://www.mhlw.go.jp/mamorouyokokoro/soudan/sns/index.html",
};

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
        },
      },
    ],
  },
  {
    id: "mind-24h",
    heading: "こころがつらいとき（24 時間）",
    shortLabel: "こころ（24 時間）",
    entries: [
      {
        id: "inochi-sos",
        name: "#いのちSOS",
        tel: "0120-061-338",
        hours: "24 時間 365 日・無料",
        source: MHLW_TEL,
      },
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
        source: MHLW_TEL,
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
          { label: "ナビダイヤル（10〜22 時・通話料あり）", tel: "0570-783-556" },
          { label: "IP 電話から（通話料あり）", tel: "03-6634-7830" },
        ],
        source: MHLW_TEL,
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
        source: { title: "DV相談＋（内閣府）", url: "https://soudanplus.jp/" },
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
        },
      },
      {
        id: "police-9110",
        name: "警察の相談（#9110）",
        tel: "#9110",
        hours: "緊急でない相談の窓口です。受付時間は地域によって違います。",
        notes: ["事件や事故など、いますぐ危ないときは 110 番へ。"],
        source: { title: "警察庁 ご意見・ご相談", url: "https://www.npa.go.jp/goiken/index.html" },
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
        },
      },
    ],
  },
];
