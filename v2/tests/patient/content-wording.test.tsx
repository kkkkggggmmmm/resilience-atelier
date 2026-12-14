// @vitest-environment jsdom
// B-11：教材の文の 3 つの直し（効果の言い切り・二重の条件・場面の食い違い）を検査で固定する。
// - 条件ミックスの「持ち帰り案」は、ポケットと同じ「もし：／まず：」の形で出し、「もし「〜たら」なら」と条件を重ねない。
// - 工夫の効果を大きく言い切る表現（即効性・大幅に・格段に・大きく節約）は、禁止表現辞書（efficacy-overclaim）で止める。
// - 教材「返事は、確かめてからでいい」の場面（会議の終わりぎわ・今日中・午後に返事）を 1 つにそろえる。
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConditionMixPanel } from "../../src/patient/mix/ConditionMixPanel.tsx";
import { evaluateConditionMix } from "../../src/patient/mix/conditionMix.ts";
import { getProfileForModule, PATIENT_FORBIDDEN_DICTIONARY, PATIENT_MODULES, PATIENT_SCENARIOS } from "../../src/patient/patientData.ts";
import { findForbiddenAssertions } from "../../src/shared/forbiddenPhrases.ts";
import { savedNow } from "../support/savedNow.ts";

afterEach(() => {
  cleanup();
});

const practiceModules = PATIENT_MODULES.filter(
  (mod) => mod.riskTier !== "TIER_3_CONSULT_SAFETY_ONLY" && mod.patientCopy.allowSelfPractice,
);
const conditions = PATIENT_SCENARIOS.conditions;

/** 条件ミックスで出せる 55 通りすべての結果（モジュール × 生活条件）。 */
const allMixes = practiceModules.flatMap((mod) =>
  conditions.map((cond) => {
    const result = evaluateConditionMix(mod, cond.id, PATIENT_SCENARIOS);
    if (!result.ok) {
      throw new Error(`${mod.id} × ${cond.id} が出せません（${result.error}）`);
    }
    return { key: `${mod.id} × ${cond.id}`, mod, cond, mix: result.value };
  }),
);

/** 「もし：」のあとに、そのまま 1 つの条件として読める終わり方 */
const ONE_CONDITION_ENDING = /(?:たら|ときは|なら)$/u;
/** 条件を二重にしてしまう形（「〜たら」なら／〜たらなら）と、文を「」で包み直す古い型（もし「…」） */
const DOUBLED_CONDITION = /(?:たら|ときは|なら)」?なら|もし「/u;

describe("B-11 condition mix takeaway (no doubled condition)", () => {
  it("covers 11 practice modules × 5 conditions = 55 combinations", () => {
    expect(practiceModules).toHaveLength(11);
    expect(allMixes).toHaveLength(55);
  });

  it("ends every 「もし」 line as one condition (〜たら／〜ときは／〜なら), so it reads naturally after 「もし：」", () => {
    const offenders = allMixes.filter(({ mix }) => !ONE_CONDITION_ENDING.test(mix.takeawayIf)).map(({ key, mix }) => `${key}: ${mix.takeawayIf}`);
    expect(offenders).toEqual([]);
  });

  it("shows the takeaway on screen in the pocket's もし：／まず： form, with no doubled condition, for all 55 combinations", () => {
    const offenders: string[] = [];
    for (const mod of practiceModules) {
      const { container, unmount } = render(
        <ConditionMixPanel module={mod} introCopy="" onRecordTriedMix={() => undefined} onSaveTakeaway={savedNow} />,
      );
      for (const { cond, mix, key } of allMixes.filter((entry) => entry.mod.id === mod.id)) {
        fireEvent.click(within(container).getByRole("button", { name: cond.label }));
        const takeaway = container.querySelector(".mix-takeaway");
        const lines = [...(takeaway?.querySelectorAll(".mix-takeaway__line") ?? [])].map((line) => line.textContent);
        if (lines[0] !== `もし：${mix.takeawayIf}` || lines[1] !== `まず：${mix.takeawayThen}`) {
          offenders.push(`${key}: 形が違います（${lines.join(" / ")}）`);
        }
        const shown = takeaway?.textContent ?? "";
        if (DOUBLED_CONDITION.test(shown)) {
          offenders.push(`${key}: 条件が二重です（${shown}）`);
        }
      }
      unmount();
    }
    expect(offenders).toEqual([]);
  });

  it("would catch the old template (the regex is not vacuous)", () => {
    expect(DOUBLED_CONDITION.test("もし「急に返事を求められたら」なら、まず「確認します」")).toBe(true);
    expect(DOUBLED_CONDITION.test("もし：急に返事を求められたらまず：「確認して、午後にお返事します。」と伝える。")).toBe(false);
    // 「〜なければならなくなったら」の「ばなら」は条件の重なりではない
    expect(DOUBLED_CONDITION.test("もし：騒がしい場所で電話に出なければならなくなったら")).toBe(false);
  });
});

describe("B-11 overclaim wording", () => {
  // B-11 の直し前に条件ミックスの「この条件での強み」にあった、効果を大きく言い切る文（そのまま）。
  const STRONG_CLAIMS_BEFORE_B11 = [
    "視界に人の動きが入りにくい壁際と耳栓の組み合わせは、刺激の総量をその場で直接減らせる即効性があります。",
    "混雑や騒音が強い時間帯の用事を、空いている朝や平日へ組み替えるだけで消耗を大幅に減らせます。",
    "一行の頼みごとはそのままチャット・付箋・メールの本文になるため、口頭より格段に伝えやすくなります。",
    "余力が少ない日ほど、壁際や端の席・耳栓を先に選ぶだけで「我慢に使う電池」を大きく節約できます。",
    "窓口や受付で声が出しにくい日、同行者に最初の一声だけ助けてもらうと心理的な壁が大きく下がります。",
  ];

  it.each(STRONG_CLAIMS_BEFORE_B11)("now stops the strong claim that used to be in the mix data: %s", (sentence) => {
    expect(findForbiddenAssertions(sentence, PATIENT_FORBIDDEN_DICTIONARY).map((hit) => hit.phraseId)).toContain("efficacy-overclaim");
  });

  it("finds no forbidden assertion in anything the mix panel can show, including the composed default lines", () => {
    const hits = allMixes.flatMap(({ key, mix }) =>
      [mix.strength, mix.remainingBurden, mix.alternative, mix.takeawayIf, mix.takeawayThen].flatMap((text) =>
        findForbiddenAssertions(text, PATIENT_FORBIDDEN_DICTIONARY).map((hit) => `${key}: ${hit.matched}（${hit.phraseId}）`),
      ),
    );
    expect(hits).toEqual([]);
  });

  it("does not promise safety, a full stop to burden, or an exact amount of relief in any 「この条件での強み」", () => {
    // 辞書は「強い言い切り」の型だけを止める。ここでは、強みの文が安全・負担ゼロ・量（半分）を約束していないことを固定する。
    const PROMISE = /安全に|負担がありません|半分に|十分役立|だけで足ります|少なく安心です/u;
    const offenders = allMixes.filter(({ mix }) => PROMISE.test(mix.strength)).map(({ key, mix }) => `${key}: ${mix.strength}`);
    expect(offenders).toEqual([]);
  });
});

describe("B-11 the scene of 「返事は、確かめてからでいい」 tells one story", () => {
  const scene = getProfileForModule("mod-pause-reply")?.curatedScene;

  it("asks the same question in the pause prompt and the script, at the end of a meeting, answered by 「午後にお返事します」", () => {
    expect(scene).toBeDefined();
    if (scene === undefined) {
      return;
    }
    const question = scene.scriptLines[0]?.line ?? "";
    expect(question).toBe("この資料、今日中にいける？");
    expect(scene.pausePrompt).toContain(`「${question}」`);
    expect(scene.captions[0]).toContain("会議の終わりぎわ");
    expect(scene.stillFrames[0]?.visual).toContain("会議の終わりぎわ");
    const reply = scene.scriptLines.at(-1)?.line ?? "";
    expect(reply).toBe("確認して、午後にお返事します。");
    expect(scene.captions.at(-1)).toContain(reply);
    expect(scene.stillFrames.at(-1)?.caption).toContain(reply);
  });

  it("keeps no trace of the other version of the scene (来週の水曜・デスク横)", () => {
    expect(JSON.stringify(scene)).not.toMatch(/水曜|デスク/u);
  });
});
