/**
 * 臨床ガード: 医療者版の文章に、処方の手本や診断の断定として読める書き方が混ざっていないかを探す。
 * spec/SPEC-clinician-formulation-os.md 第 6.6 節（Never: 個別処方・用量・増減・中止の推奨）と第 4.2 節（診断確定の混入の遮断）。
 *
 * 2026-12-03 の人間の選択により、薬は「種類名」（例: 気分安定薬・抗精神病薬）までしか書かない。そのため次の 4 つを検出する。
 *   - dose: 用量・回数（例: 「200mg」「2 錠」「1 日 3 回」）
 *   - drug_name: 薬の一般名（例: 「リチウム」「クエチアピン」）。体内物質（メラトニン等）は含めない。
 *   - prescribing_directive: 処方の指示（例: 「減量すべき」「服薬を中止してください」）
 *   - diagnostic_certainty: 診断の確定・断定（例: 「双極症と診断できる」「間違いなく」）
 *
 * 照合の前に NFKC で正規化し（全角英数字→半角など）、空白を除き、英字を小文字にする。
 * 診断の断定は、直後（同じ文の中）に否定・留保・問いかけが続くものを数えない（例: 「〜と診断できるとは限らない」）。
 * 処方の指示は、問いかけ（「減量すべきかどうか」）だけを除く。「中止すべきではない」も処方の指示なので数える。
 * validate:content（症例データ）と、カンファレンスの出力検証ゲート（AI の出力）の両方で同じものを使う。
 */

export const GUARD_KINDS = ["dose", "drug_name", "prescribing_directive", "diagnostic_certainty"] as const;
export type GuardKind = (typeof GUARD_KINDS)[number];

export const GUARD_KIND_LABELS: Readonly<Record<GuardKind, string>> = {
  dose: "用量・回数",
  drug_name: "薬の一般名",
  prescribing_directive: "処方の指示",
  diagnostic_certainty: "診断の確定・断定",
};

export interface GuardHit {
  readonly kind: GuardKind;
  readonly matched: string;
}

export const normalizeClinicalText = (text: string): string => text.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();

const DOSE_PATTERNS: readonly RegExp[] = [
  /\d+(?:\.\d+)?(?:mg|μg|mcg|ml|ミリグラム|マイクログラム|ミリリットル|錠|カプセル|アンプル)/gu,
  /1日\d+回|\d+回\/日|毎食後/gu,
];

/**
 * 精神科でよく使う薬の一般名（カタカナと英語）。種類名（「抗うつ薬」など）は書いてよいので含めない。
 * 体内物質・ホルモン（メラトニン・コルチゾール等）は生理の説明に必要なので含めない。
 */
export const DRUG_NAMES: readonly string[] = [
  // 抗うつ薬
  "フルオキセチン", "パロキセチン", "セルトラリン", "フルボキサミン", "エスシタロプラム", "シタロプラム",
  "ミルナシプラン", "デュロキセチン", "ベンラファキシン", "ミルタザピン", "ボルチオキセチン", "トラゾドン",
  "アミトリプチリン", "イミプラミン", "クロミプラミン", "ノルトリプチリン", "アモキサピン", "マプロチリン",
  "ミアンセリン", "スルピリド",
  // 気分安定薬
  "リチウム", "バルプロ酸", "カルバマゼピン", "ラモトリギン",
  // 抗精神病薬
  "ハロペリドール", "クロルプロマジン", "レボメプロマジン", "リスペリドン", "パリペリドン", "オランザピン",
  "クエチアピン", "アリピプラゾール", "ブレクスピプラゾール", "ルラシドン", "アセナピン", "ブロナンセリン",
  "ペロスピロン", "クロザピン", "ゾテピン",
  // 抗不安薬・睡眠薬
  "ジアゼパム", "ロラゼパム", "アルプラゾラム", "エチゾラム", "クロナゼパム", "ブロマゼパム", "ゾルピデム",
  "ゾピクロン", "エスゾピクロン", "トリアゾラム", "ブロチゾラム", "フルニトラゼパム", "スボレキサント",
  "レンボレキサント", "ラメルテオン",
  // その他
  "メチルフェニデート", "アトモキセチン", "グアンファシン", "リスデキサンフェタミン", "ビペリデン",
  "トリヘキシフェニジル", "ナルメフェン", "アカンプロサート", "ジスルフィラム", "シアナミド", "エスケタミン",
  // 英語表記
  "fluoxetine", "paroxetine", "sertraline", "fluvoxamine", "escitalopram", "citalopram", "duloxetine",
  "venlafaxine", "mirtazapine", "vortioxetine", "trazodone", "amitriptyline", "lithium", "valproate",
  "valproic", "carbamazepine", "lamotrigine", "haloperidol", "risperidone", "paliperidone", "olanzapine",
  "quetiapine", "aripiprazole", "brexpiprazole", "lurasidone", "asenapine", "clozapine", "lorazepam",
  "alprazolam", "clonazepam", "zolpidem", "suvorexant", "lemborexant", "methylphenidate", "atomoxetine",
  "guanfacine", "esketamine",
];

const escapeForRegex = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const DRUG_PATTERN = new RegExp(DRUG_NAMES.map((name) => escapeForRegex(normalizeClinicalText(name))).join("|"), "gu");

/** 指示・推奨の言い回し（文末側）。 */
const DIRECTIVE_TAIL =
  "(?:を|が|は)?(?:する|して|し|す|る|て)?(?:こと)?(?:が|を)?(?:べき|べし|ましょう|ください|下さい|なさい|望ましい|推奨|適切|妥当|ほうがよい|方がよい|とよい)";

const PRESCRIBING_PATTERNS: readonly RegExp[] = [
  // それ自体が薬の操作を指す言葉
  new RegExp(`(?:増量|減量|減薬|漸減|休薬|断薬|増薬)${DIRECTIVE_TAIL}`, "gu"),
  // 薬の文脈での中止・変更・追加など
  new RegExp(
    `(?:薬|剤|処方|投与|服薬|服用|用量)[^。]{0,10}?(?:中止|中断|変更|切り替え|切替|追加|併用|開始|導入|継続|増や|減ら|やめ|止め)${DIRECTIVE_TAIL}`,
    "gu",
  ),
];

const CERTAINTY_PATTERNS: readonly RegExp[] = [
  /と(?:確定)?診断(?:でき|され|し|す|が確定)(?:る|た|ます|ている)?/gu,
  /診断(?:は|が)[^。]{0,20}?(?:で確定|に確定|確定的|確定する|確定した|確実)/gu,
  /(?:間違いなく|疑いなく|疑いの余地なく|断定できる)/gu,
];

const SENTENCE_END = /[。.!?]/u;
const CLAUSE_LIMIT = 24;
/** 一致の直後にあれば、断定・指示ではないとみなす言い回し（否定・留保・問いかけ・前置き）。 */
const EXCUSE_MARKERS = [
  "とは限",
  "とは言え",
  "とはいえな",
  "とは言い切れ",
  "とは断定でき",
  "わけではな",
  "ではな",
  "ではあ",
  "ていな",
  "前に",
  "ものではな",
] as const;
const NEGATION_AT_START = /^(?:な|ず|ません)/u;
const QUESTION_AT_START = /^か/u;

/** none: 除外しない／question: 問いかけだけ除く／hedge: 否定・留保・問いかけ・前置きを除く */
type Excuse = "none" | "question" | "hedge";

function clauseAfter(normalized: string, end: number): string {
  const rest = normalized.slice(end);
  const stop = rest.search(SENTENCE_END);
  return rest.slice(0, Math.min(stop === -1 ? rest.length : stop, CLAUSE_LIMIT));
}

function isExcused(clause: string, excuse: Excuse): boolean {
  if (excuse === "none") {
    return false;
  }
  if (QUESTION_AT_START.test(clause) || clause.includes("かどうか")) {
    return true;
  }
  return excuse === "hedge" && (NEGATION_AT_START.test(clause) || EXCUSE_MARKERS.some((marker) => clause.includes(marker)));
}

function collect(normalized: string, kind: GuardKind, patterns: readonly RegExp[], excuse: Excuse): GuardHit[] {
  const hits: GuardHit[] = [];
  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const matched = match[0];
      if (matched !== "" && !isExcused(clauseAfter(normalized, match.index + matched.length), excuse)) {
        hits.push({ kind, matched });
      }
    }
  }
  return hits;
}

export interface GuardOptions {
  /** 調べる種類（既定: 4 つすべて） */
  readonly kinds?: readonly GuardKind[];
}

/** 文の中の、処方の手本や診断の断定として読める書き方を探す。 */
export function findClinicalGuardHits(text: string, options: GuardOptions = {}): GuardHit[] {
  const kinds = new Set<GuardKind>(options.kinds ?? GUARD_KINDS);
  const normalized = normalizeClinicalText(text);
  return [
    ...(kinds.has("dose") ? collect(normalized, "dose", DOSE_PATTERNS, "none") : []),
    ...(kinds.has("drug_name") ? collect(normalized, "drug_name", [DRUG_PATTERN], "none") : []),
    ...(kinds.has("prescribing_directive") ? collect(normalized, "prescribing_directive", PRESCRIBING_PATTERNS, "question") : []),
    ...(kinds.has("diagnostic_certainty") ? collect(normalized, "diagnostic_certainty", CERTAINTY_PATTERNS, "hedge") : []),
  ];
}
