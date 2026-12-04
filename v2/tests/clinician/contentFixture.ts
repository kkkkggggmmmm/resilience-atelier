// A small, fully valid set of clinician content for the validator tests (one synthetic case, a ledger, five figures).
// Tests clone it and break one thing at a time. Not real clinical content.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ContentSources } from "../../src/clinician/model/contentCheck.ts";

const sharedDir = fileURLToPath(new URL("../../data/shared/", import.meta.url));
const readShared = (name: string): unknown => JSON.parse(readFileSync(join(sharedDir, name), "utf8"));

const review = { medicalReview: "NOT_RUN", readerCheck: "NOT_RUN" };

const lens = (layer: string, index: number, level: string, animation: string): Record<string, unknown> => ({
  id: `lens-test-${String(index)}`,
  layer,
  discipline: "テスト用の学問",
  evidenceLevel: level,
  summary: "このレンズで見える維持の仕組みの要約です。",
  sourceIds: level === "L1_GUIDELINE_RCT" ? ["src-test-guideline"] : ["src-test-theory"],
  groundedFactIds: ["F01", "F02"],
  falsificationCheck: "この仮説が外れているときに観察される所見です。",
  nextQuestion: "次に確かめる一問をここに書きます。",
  doNotOverclaim: "このレンズだけで決めつけてはいけない点です。",
  ...(level === "L3_WORKING_HYPOTHESIS" || level === "L4_INTERPRETIVE_FRAME" ? { competingHypothesis: "競合する代替仮説です。" } : {}),
  animationIds: [animation],
});

const turn = (perspective: string): Record<string, unknown> => ({
  perspective,
  statement: "この視点から見える論点を述べます（F01）。",
  factIds: ["F01"],
  evidenceLevel: "L3_WORKING_HYPOTHESIS",
  falsificationCheck: "外れていれば別の所見が見えるはずです。",
});

export function validCase(): Record<string, unknown> {
  return {
    id: "C-01",
    version: "0.1.0",
    batch: "V1a",
    synthetic: true,
    clinicalLevel: "神経症水準",
    workingTitle: "テスト用の合成症例",
    baselineFocus: "鑑別と安全の確認",
    keyLayers: ["L2_learning_cognition", "L3_decision_friction"],
    safetyFirst: false,
    facts: [
      { id: "F01", section: "chief_complaint", text: "確認をやめられない。" },
      { id: "F02", section: "cross_sectional", text: "不安が強い。" },
      { id: "F03", section: "longitudinal", text: "半年前から続く。" },
      { id: "F04", section: "physical_medication", text: "服薬はしていない。" },
      { id: "F05", section: "life_environment", text: "職場で指示が曖昧。" },
      { id: "F06", section: "life_environment", text: "前医で不安症と診断されたことがある。" },
    ],
    baseline: {
      priorityNote: "安全と鑑別を先に確かめる。",
      sourceIds: ["src-test-guideline"],
      symptoms: [{ item: "確認行動", status: "observed", factIds: ["F01"] }],
      course: [{ item: "半年の経過", status: "observed", factIds: ["F03"] }],
      differentials: [
        { item: "不安症", status: "observed", factIds: ["F02"] },
        { item: "職場の威圧", status: "to_confirm", factIds: [] },
      ],
      safety: [{ item: "希死念慮の有無", status: "to_confirm", factIds: [] }],
    },
    lenses: [
      lens("L1_body_pharma", 1, "L1_GUIDELINE_RCT", "anim-friction-energy"),
      lens("L2_learning_cognition", 2, "L2_OBSERVATIONAL_BASIC", "anim-avoidance-loop"),
      lens("L3_decision_friction", 3, "L3_WORKING_HYPOTHESIS", "anim-med-vs-function"),
      lens("L4_relation_psychodynamic", 4, "L4_INTERPRETIVE_FRAME", "anim-defense-projection"),
      lens("L5_evolution_ecology", 5, "L4_INTERPRETIVE_FRAME", "anim-smoke-detector"),
    ],
    forbiddenLeaps: ["進化の説明だけで職場の現実の問題を見落とす。"],
    selfCheck: {
      ruleOutOptions: [
        { id: "check-a", label: "希死念慮" },
        { id: "check-b", label: "職場の威圧" },
        { id: "check-c", label: "身体疾患" },
        { id: "check-d", label: "物質使用" },
      ],
    },
    conference: {
      topics: [
        {
          id: "topic-one",
          kind: "debate",
          question: "確認行動は何に維持されているか。",
          fixedDebate: {
            turns: [turn("symptom_pharma"), turn("behavior_economics"), turn("dynamic_development")],
            tensions: ["学習と力動のどちらを先に見るか。"],
            nextQuestions: ["確認をしなかった日に何が起きたか。"],
          },
        },
        {
          id: "topic-two",
          kind: "translate",
          question: "損失回避を ABA の言葉に言い換える。",
          fixedDebate: {
            turns: [turn("behavior_economics"), turn("evolution_health"), turn("symptom_pharma")],
            tensions: ["比喩が強すぎないか。"],
            nextQuestions: ["本人の言葉ではどう言うか。"],
          },
        },
      ],
    },
    interventionMap: [
      {
        layer: "baseline_clinical",
        priority: 1,
        ruleOutFirst: ["希死念慮の確認"],
        patientModuleIds: ["mod-safety-support"],
        sisterAppIds: [],
        reviseWhen: "危険が見えたら、ほかの層より先に扱う。",
      },
      {
        layer: "L2_learning_cognition",
        priority: 2,
        ruleOutFirst: ["強迫症状の程度"],
        patientModuleIds: ["mod-compare-guess"],
        sisterAppIds: [],
        reviseWhen: "確認が減らないときは見直す。",
      },
      {
        layer: "L3_decision_friction",
        priority: 3,
        ruleOutFirst: ["業務量の現実"],
        patientModuleIds: ["mod-reschedule"],
        sisterAppIds: ["mi-practice"],
        reviseWhen: "両価性が見えないときは見直す。",
      },
    ],
    reviewStatus: { ...review },
  };
}

export function validSources(): Record<string, unknown> {
  return {
    version: "0.1.0",
    sources: [
      {
        id: "src-test-guideline",
        kind: "guideline",
        title: "テスト用ガイドライン",
        publisher: "テスト学会",
        year: 2022,
        url: "https://example.org/guideline",
        checkedOn: "2026-12-03",
        checkScope: "書誌情報のみ（テスト用）",
      },
      {
        id: "src-test-theory",
        kind: "theory",
        title: "テスト用の理論",
        authors: "Test A",
        publisher: "Test Journal",
        year: 2001,
        url: "https://example.org/theory",
        checkedOn: "2026-12-03",
        checkScope: "書誌情報のみ（テスト用）",
      },
    ],
  };
}

const animation = (id: string): Record<string, unknown> => ({
  id,
  title: "テスト用の図解",
  disciplines: ["行動経済学"],
  evidenceLevel: "L3_WORKING_HYPOTHESIS",
  sourceIds: ["src-test-theory"],
  durationSeconds: 20,
  params: [{ id: "friction", label: "摩擦", min: 0, max: 10, step: 1, default: 5, lowLabel: "低い", highLabel: "高い" }],
  steps: ["一段目", "二段目", "三段目"],
  modelNotice: "説明用の模式図です。実データや個人の予測ではありません。",
  doNotOverclaim: "図の形をそのまま個人に当てはめない。",
  reviewStatus: { ...review },
});

export function validAnimations(): Record<string, unknown> {
  return {
    version: "0.1.0",
    animations: ["anim-avoidance-loop", "anim-friction-energy", "anim-smoke-detector", "anim-med-vs-function", "anim-defense-projection"].map(
      animation,
    ),
  };
}

// ------------------------------------------------------------------ 1 か所だけ壊すための道具
// "lenses.0.summary" のような道筋（点で区切ったキーと番号）で、入れ子の値を読み書きする。
// テストで any 型を使わずに、壊れたデータを作るため。

type JsonContainer = Record<string, unknown>;
const isContainer = (value: unknown): value is JsonContainer => typeof value === "object" && value !== null;

export function getAt(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const key of path.split(".")) {
    if (!isContainer(current)) {
      throw new Error(`道筋 ${path} の途中（${key}）が、オブジェクトでも配列でもありません。`);
    }
    current = current[key];
  }
  return current;
}

export function getArrayAt(root: unknown, path: string): unknown[] {
  const value = getAt(root, path);
  if (!Array.isArray(value)) {
    throw new Error(`道筋 ${path} の値が配列ではありません。`);
  }
  return value;
}

function parentAt(root: unknown, path: string): { readonly parent: JsonContainer; readonly key: string } {
  const keys = path.split(".");
  const key = keys.pop();
  const parent = keys.length === 0 ? root : getAt(root, keys.join("."));
  if (key === undefined || !isContainer(parent)) {
    throw new Error(`道筋 ${path} の親が見つかりません。`);
  }
  return { parent, key };
}

export function setAt(root: unknown, path: string, value: unknown): void {
  const { parent, key } = parentAt(root, path);
  parent[key] = value;
}

export function deleteAt(root: unknown, path: string): void {
  const { parent, key } = parentAt(root, path);
  Reflect.deleteProperty(parent, key);
}

export function validContent(caseRaw: unknown = validCase()): ContentSources {
  return {
    cases: [{ fileName: "C-01.json", raw: caseRaw }],
    sources: validSources(),
    animations: validAnimations(),
    modules: readShared("modules.json"),
    sisterApps: readShared("sister-apps.json"),
  };
}
