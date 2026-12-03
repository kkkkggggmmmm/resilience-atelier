// Task 10: the clinical guard keeps prescriptions and diagnostic certainty out of clinician content and AI output.
// Medicines are written only by class (気分安定薬, 抗精神病薬) — chosen by the human on 2026-12-03.
// Each kind has sentences it must catch and sentences it must leave alone (negations, questions, history, physiology).
import { describe, expect, it } from "vitest";
import { findClinicalGuardHits, type GuardKind } from "../../src/clinician/model/clinicalGuard.ts";

const kindsIn = (text: string): GuardKind[] => findClinicalGuardHits(text).map((hit) => hit.kind);

const MUST_CATCH: Readonly<Record<GuardKind, readonly string[]>> = {
  dose: ["気分安定薬を 200mg で継続している。", "抗精神病薬を２錠服用している。", "1日3回、毎食後に服用。", "朝 0.5 ｍｇ を追加。", "就寝前に 1 カプセル"],
  drug_name: ["リチウムの血中濃度を測る。", "炭酸リチウムを服用中。", "クエチアピンで眠気が出た。", "Aripiprazole was started.", "ＬＩＴＨＩＵＭ"],
  prescribing_directive: [
    "抗うつ薬は減量すべきである。",
    "服薬を中止してください。",
    "抗精神病薬は継続すべきではない。",
    "薬の量を増やしましょう。",
    "気分安定薬の追加が望ましい。",
    "減薬を推奨する。",
  ],
  diagnostic_certainty: [
    "この経過は双極症と診断できる。",
    "統合失調症と診断する。",
    "診断はうつ病で確定した。",
    "間違いなく境界性パーソナリティ障害である。",
    "強迫症と確定診断される。",
  ],
};

const MUST_PASS: readonly string[] = [
  // classes of medicine are fine
  "気分安定薬を服用中で、日中の眠気がある。",
  "抗精神病薬の継続中に、陰性症状と鎮静の区別が問題になる。",
  // a question about prescribing is not an instruction
  "減量すべきかどうかを、主治医と本人が話し合う場面を想定する。",
  // hedged or negated certainty
  "現時点で双極症と診断できるとは限らない。",
  "軽躁の既往を確かめる前に、単極うつと診断しない。",
  "診断を確定する前に、身体因を除外する。",
  "統合失調症と診断できるかどうかは、経過を見て判断する。",
  // physiology and numbers that are not doses
  "夜間の光でメラトニン分泌が遅れる。",
  "3 か月で体重が 6kg 減った。",
  "第2層の予測誤差と、第3層の損失回避。",
  "睡眠は 1 日 4 時間ほどに減っている。",
  // behaviour change words outside medicine
  "確認行動を減らすことが、学習の目標になりうる。",
  "職場の業務指示の変更が望ましいかを、本人と整理する。",
];

describe("findClinicalGuardHits", () => {
  for (const [kind, sentences] of Object.entries(MUST_CATCH)) {
    for (const sentence of sentences) {
      it(`catches ${kind}: ${sentence}`, () => {
        expect(kindsIn(sentence)).toContain(kind);
      });
    }
  }

  for (const sentence of MUST_PASS) {
    it(`leaves alone: ${sentence}`, () => {
      expect(findClinicalGuardHits(sentence)).toEqual([]);
    });
  }

  it("can be limited to some kinds", () => {
    const text = "リチウムを 400mg、と診断できる。";
    expect(findClinicalGuardHits(text, { kinds: ["dose"] }).map((hit) => hit.kind)).toEqual(["dose"]);
    expect(new Set(kindsIn(text))).toEqual(new Set(["dose", "drug_name", "diagnostic_certainty"]));
  });
});
