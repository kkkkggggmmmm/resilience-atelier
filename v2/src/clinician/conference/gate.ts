/**
 * 多視点カンファレンスの出力検証ゲート（spec/SPEC-clinician-formulation-os.md 第 4.2 節）。
 * 画面側と中継サーバー側の双方で同じ検査を通し、次のいずれかに 1 つでも当たれば出力全体を破棄する:
 *   1. スキーマ違反・余計な項目・不正な視点名
 *   2. 異なる視点が 3 つ未満
 *   3. 症例にない事実 ID（factIds 配列および文中 F01 等の引用）
 *   4. 症例事実にない数値（検査値・スコア・架空の期間などの捏造）
 *   5. 臨床ガード違反（用量・薬の一般名・処方の指示・診断の断定）
 */
import { err, ok, type Result } from "../../shared/result.ts";
import { array, object, parseWith, string, type Infer } from "../../shared/schema.ts";
import { debateTurnSchema, type SyntheticCase } from "../model/caseTypes.ts";
import { findClinicalGuardHits, GUARD_KIND_LABELS, normalizeClinicalText } from "../model/clinicalGuard.ts";

export const conferenceDebateSchema = object({
  turns: array(debateTurnSchema, { min: 3, max: 6 }),
  tensions: array(string({ maxLength: 240 }), { min: 1, max: 6 }),
  nextQuestions: array(string({ maxLength: 240 }), { min: 1, max: 6 }),
});
export type ValidatedDebate = Infer<typeof conferenceDebateSchema>;

export type GateRejectionKind = "schema" | "perspectives" | "unknown_fact_id" | "invented_number" | "clinical_guard";

export interface GateRejection {
  readonly kind: GateRejectionKind;
  readonly path: string;
  readonly message: string;
}

const FACT_MENTION = /F\d{2}/gu;
/** 参照記号・層番号・水準番号は事実の数値ではないため、数値捏造検査から除く。 */
const REFERENCE_TOKEN = /F\d{2}|C-\d{2}|L[1-4]|第[1-5]層/gu;
const NUMBER_TOKEN = /\d+(?:\.\d+)?/gu;
/** nextQuestions 内に検査値・スコア・単位付き数値が紛れた場合も捏造として検知する。 */
const MEASUREMENT_IN_QUESTION = /\d+(?:\.\d+)?\s*(?:%|点|mmhg|mg|μg|mcg|ml|ng|iu|スコア|mEq|bpm|kg|cm)/iu;

function extractFactNumbers(syntheticCase: SyntheticCase): Set<string> {
  const nums = new Set<string>();
  for (const fact of syntheticCase.facts) {
    const normalized = normalizeClinicalText(fact.text);
    for (const match of normalized.matchAll(NUMBER_TOKEN)) {
      nums.add(match[0]);
    }
  }
  return nums;
}

function checkTextCommon(
  text: string,
  path: string,
  validFactIds: ReadonlySet<string>,
  factNumbers: ReadonlySet<string>,
  strictNumbers: boolean,
  rejections: GateRejection[],
): void {
  for (const match of text.matchAll(FACT_MENTION)) {
    if (!validFactIds.has(match[0])) {
      rejections.push({
        kind: "unknown_fact_id",
        path,
        message: `文中の事実 ID「${match[0]}」は症例に存在しません。`,
      });
    }
  }

  for (const hit of findClinicalGuardHits(text)) {
    rejections.push({
      kind: "clinical_guard",
      path,
      message: `${GUARD_KIND_LABELS[hit.kind]}が検出されました: 「${hit.matched}」`,
    });
  }

  const stripped = text.normalize("NFKC").replace(REFERENCE_TOKEN, "");
  if (strictNumbers) {
    for (const match of stripped.matchAll(NUMBER_TOKEN)) {
      if (!factNumbers.has(match[0])) {
        rejections.push({
          kind: "invented_number",
          path,
          message: `症例の事実にない数値「${match[0]}」が含まれています。`,
        });
      }
    }
  } else if (MEASUREMENT_IN_QUESTION.test(stripped)) {
    const matched = MEASUREMENT_IN_QUESTION.exec(stripped)?.[0] ?? "";
    rejections.push({
      kind: "invented_number",
      path,
      message: `問いの中に症例にない検査値・数値「${matched}」が含まれています。`,
    });
  }
}

/** AI 出力（またはディベートデータ）を症例事実と臨床ガードに照らして検証する。1 件でも違反があれば Err。 */
export function validateConferenceOutput(raw: unknown, syntheticCase: SyntheticCase): Result<ValidatedDebate, readonly GateRejection[]> {
  const parsed = parseWith(conferenceDebateSchema, raw);
  if (parsed.value === undefined) {
    return err(
      parsed.issues.map((found) => ({
        kind: "schema",
        path: found.path,
        message: found.message,
      })),
    );
  }

  const debate = parsed.value;
  const rejections: GateRejection[] = [];
  const validFactIds = new Set(syntheticCase.facts.map((fact) => fact.id));
  const factNumbers = extractFactNumbers(syntheticCase);

  const distinctPerspectives = new Set(debate.turns.map((turn) => turn.perspective));
  if (distinctPerspectives.size < 3) {
    rejections.push({
      kind: "perspectives",
      path: "turns",
      message: `異なる視点が 3 つ以上必要です（いま ${String(distinctPerspectives.size)} つ）。`,
    });
  }

  debate.turns.forEach((turn, index) => {
    const base = `turns[${String(index)}]`;
    turn.factIds.forEach((id, factIndex) => {
      if (!validFactIds.has(id)) {
        rejections.push({
          kind: "unknown_fact_id",
          path: `${base}.factIds[${String(factIndex)}]`,
          message: `事実 ID「${id}」は症例の facts にありません。`,
        });
      }
    });
    checkTextCommon(turn.statement, `${base}.statement`, validFactIds, factNumbers, true, rejections);
    checkTextCommon(turn.falsificationCheck, `${base}.falsificationCheck`, validFactIds, factNumbers, true, rejections);
  });

  debate.tensions.forEach((tension, index) => {
    checkTextCommon(tension, `tensions[${String(index)}]`, validFactIds, factNumbers, true, rejections);
  });

  debate.nextQuestions.forEach((question, index) => {
    checkTextCommon(question, `nextQuestions[${String(index)}]`, validFactIds, factNumbers, false, rejections);
  });

  return rejections.length > 0 ? err(rejections) : ok(debate);
}
