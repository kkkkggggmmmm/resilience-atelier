/**
 * 当事者コピーの禁止断定表現の辞書と、照合のしくみ（spec/SPEC-shared-ontology.md 第 6.3 節ルール 3）。
 *
 * - 照合の前に、文字を NFKC で正規化し（全角英数字→半角など）、空白を取り除く。
 * - 否定・留保（「〜とは限りません」「〜わけではありません」）や問いかけ（「〜てよいかどうか」）が
 *   同じ文の中で直後に続く一致は、断定ではないので数えない（許可例外）。
 * - 辞書の各項目は「必ず検出する例文」と「検出してはいけない例文」を持ち、読み込みのたびに自己検査する。
 *   パターンを緩めすぎたり広げすぎたりすると、その時点で失敗する。
 */
import { issue, type OntologyIssue } from "./issues.ts";
import { err, ok, type Result } from "./result.ts";

export const FORBIDDEN_CATEGORIES = [
  "efficacy_assertion",
  "etiology_assertion",
  "medication_decision",
  "self_diagnosis",
  "absolute_safety",
  "care_avoidance",
] as const;
export type ForbiddenCategory = (typeof FORBIDDEN_CATEGORIES)[number];

export interface ForbiddenPhrase {
  id: string;
  category: ForbiddenCategory;
  /** JavaScript の正規表現。正規化（NFKC・空白除去）した文に対して照合する。 */
  pattern: string;
  description: string;
  /** 必ず検出されるべき例文 */
  mustMatch: readonly string[];
  /** どの禁止表現にも検出されてはいけない例文（否定文・問いかけ・似た別の語） */
  mustNotMatch: readonly string[];
}

export interface ForbiddenPhraseDictionary {
  version: string;
  phrases: readonly ForbiddenPhrase[];
}

interface CompiledPhrase {
  readonly id: string;
  readonly category: ForbiddenCategory;
  readonly regex: RegExp;
}

/** 自己検査を通った辞書。compileDictionary だけが作る。 */
export interface CompiledDictionary {
  readonly version: string;
  readonly phrases: readonly CompiledPhrase[];
}

export interface ForbiddenHit {
  readonly phraseId: string;
  readonly category: ForbiddenCategory;
  readonly matched: string;
}

/** 一致の直後（同じ文の中）にあれば、断定ではないとみなす否定・留保の言い回し。 */
export const NEGATION_MARKERS = [
  "とは限ら",
  "とは限り",
  "とは言え",
  "とはいえな",
  "とは言い切れ",
  "とは断定でき",
  "と断定でき",
  "わけではな",
  "わけではあ",
  "わけじゃな",
  "ものではな",
  "ものではあ",
  "保証はでき",
  "保証できな",
  "と決めつけな",
] as const;

/**
 * 「〜てよいか」「〜かどうか」のような問いかけ。
 * ただし「〜かもしれない」（断定の言い換え）と「〜から」（理由づけ。断定を強める）は問いかけではないので除く。
 */
const QUESTION_FOLLOWS = /^か(?!も|ら)/u;
const SENTENCE_END = /[。.!?]/u;
/** 否定・問いかけを探す範囲（一致の直後から、文の終わりまで。最大この文字数） */
const CLAUSE_LIMIT = 24;

export const normalizeForMatching = (text: string): string => text.normalize("NFKC").replace(/\s+/gu, "");

function isExcused(normalized: string, end: number): boolean {
  const rest = normalized.slice(end);
  const stop = rest.search(SENTENCE_END);
  const clause = rest.slice(0, Math.min(stop === -1 ? rest.length : stop, CLAUSE_LIMIT));
  return QUESTION_FOLLOWS.test(clause) || NEGATION_MARKERS.some((marker) => clause.includes(marker));
}

function hitsOf(text: string, phrases: readonly CompiledPhrase[]): ForbiddenHit[] {
  const normalized = normalizeForMatching(text);
  const hits: ForbiddenHit[] = [];
  for (const phrase of phrases) {
    for (const match of normalized.matchAll(phrase.regex)) {
      const matched = match[0];
      if (matched !== "" && !isExcused(normalized, match.index + matched.length)) {
        hits.push({ phraseId: phrase.id, category: phrase.category, matched });
      }
    }
  }
  return hits;
}

/** 文の中の禁止断定表現を探す。否定・留保・問いかけが直後に続くものは数えない。 */
export function findForbiddenAssertions(text: string, dictionary: CompiledDictionary): ForbiddenHit[] {
  return hitsOf(text, dictionary.phrases);
}

/**
 * 辞書を読み込み、自己検査する。次のどれかに当たると失敗する（ルール 3 の辞書整合）:
 * 正規表現として読めない／空文字に一致する／必ず検出すべき例文を検出できない／検出してはいけない例文を検出する／ID の重複。
 */
export function compileDictionary(source: ForbiddenPhraseDictionary): Result<CompiledDictionary, OntologyIssue[]> {
  const issues: OntologyIssue[] = [];
  const phrases: CompiledPhrase[] = [];
  const ids = new Set<string>();

  for (const phrase of source.phrases) {
    if (ids.has(phrase.id)) {
      issues.push(issue("SCHEMA", phrase.id, "id", "禁止表現の ID が重複しています。"));
    }
    ids.add(phrase.id);

    let regex: RegExp;
    try {
      regex = new RegExp(phrase.pattern, "gu");
    } catch (error: unknown) {
      issues.push(
        issue("R3_FORBIDDEN_ASSERTION", phrase.id, "pattern", `正規表現として読めません（${error instanceof Error ? error.message : String(error)}）。`),
      );
      continue;
    }
    if (new RegExp(phrase.pattern, "u").test("")) {
      issues.push(issue("R3_FORBIDDEN_ASSERTION", phrase.id, "pattern", "空の文字列に一致するため、すべての文を誤って検出します。"));
      continue;
    }
    const compiledPhrase: CompiledPhrase = { id: phrase.id, category: phrase.category, regex };
    if (phrase.mustMatch.length === 0) {
      issues.push(issue("R3_FORBIDDEN_ASSERTION", phrase.id, "mustMatch", "必ず検出すべき例文（mustMatch）が 1 つもありません。"));
    }
    for (const example of phrase.mustMatch) {
      if (hitsOf(example, [compiledPhrase]).length === 0) {
        issues.push(
          issue("R3_FORBIDDEN_ASSERTION", phrase.id, "mustMatch", `例文「${example}」を検出できません。パターンが緩すぎます。`),
        );
      }
    }
    phrases.push(compiledPhrase);
  }

  // 検出してはいけない例文は、辞書全体のどの項目にも当たってはいけない。
  for (const phrase of source.phrases) {
    for (const example of phrase.mustNotMatch) {
      const hits = hitsOf(example, phrases);
      if (hits.length > 0) {
        issues.push(
          issue(
            "R3_FORBIDDEN_ASSERTION",
            phrase.id,
            "mustNotMatch",
            `許可されるべき例文「${example}」を誤って検出します（${hits.map((hit) => hit.phraseId).join("、")}）。`,
          ),
        );
      }
    }
  }

  return issues.length > 0 ? err(issues) : ok({ version: source.version, phrases });
}
