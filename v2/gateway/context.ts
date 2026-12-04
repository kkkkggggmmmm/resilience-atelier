/**
 * 完全合成症例 JSON と選択された論点だけから、AI へ渡す参照文脈を組み立てる。
 * 実患者情報や自由記述は構造上ここに入らない。
 */
import {
  EVIDENCE_LABELS,
  LAYER_LABELS,
  PERSPECTIVE_LABELS,
  TOPIC_KIND_LABELS,
  type ConferenceTopic,
  type SyntheticCase,
} from "../src/clinician/model/caseTypes.ts";
import type { GroundedConferenceContext } from "./types.ts";

export function buildGroundedContext(syntheticCase: SyntheticCase, topic: ConferenceTopic): GroundedConferenceContext {
  const factLines = syntheticCase.facts.map((fact) => `- ${fact.id}: ${fact.text}`);
  const lensLines = syntheticCase.lenses.map(
    (lens) =>
      `- ${LAYER_LABELS[lens.layer].short}（${lens.discipline} / ${EVIDENCE_LABELS[lens.evidenceLevel].badge}）: ${lens.summary} [根拠: ${lens.groundedFactIds.join(", ")}]`,
  );
  const leapLines = syntheticCase.forbiddenLeaps.map((leap) => `- ${leap}`);
  const perspectiveLines = Object.entries(PERSPECTIVE_LABELS).map(([key, label]) => `${key}=${label}`);

  const promptText = [
    `症例 ID: ${syntheticCase.id}（完全合成症例・${syntheticCase.clinicalLevel}）`,
    `基準軸の優先原則: ${syntheticCase.baseline.priorityNote}`,
    "",
    "【参照してよい症例事実（この一覧にない事実・数値は一切補わない）】",
    ...factLines,
    "",
    "【各層の整理】",
    ...lensLines,
    "",
    "【禁止する解釈の飛躍】",
    ...leapLines,
    "",
    `【論点（${TOPIC_KIND_LABELS[topic.kind]}）】`,
    topic.question,
    "",
    "【出力ルール】",
    `- 視点（perspective）は ${perspectiveLines.join(" / ")} から 3 つ以上を含める。`,
    "- 用量・薬の一般名・処方の指示・診断の確定を書かない（薬は種類名まで）。",
    "- 各発言には必ず既存の factIds・evidenceLevel・falsificationCheck を付ける。",
  ].join("\n");

  return {
    caseId: syntheticCase.id,
    topicId: topic.id,
    topicQuestion: topic.question,
    facts: syntheticCase.facts,
    forbiddenLeaps: syntheticCase.forbiddenLeaps,
    promptText,
  };
}
