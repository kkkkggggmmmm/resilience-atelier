// C-4: 「読みやすいメモとして保存」の平文メモに、棚の画面に出している記録を同じ言葉で入れる。
// 直す前は、If-Then の条件ラベル、支えの「使いにくい日の代わり」、試した条件ミックスの控えが抜けていた。
import { describe, expect, it } from "vitest";
import { PATIENT_MODULES, PATIENT_SCENARIOS } from "../../src/patient/patientData.ts";
import { buildReadableMarkdownExport } from "../../src/patient/shelf/readableMemo.ts";
import {
  addPersonalResource,
  createEmptyPatientState,
  recordTriedMix,
  upsertPocketItem,
} from "../../src/patient/store/patientStore.ts";

const firstModule = PATIENT_MODULES[0];
const firstCondition = PATIENT_SCENARIOS.conditions[0];

const buildState = () => {
  if (firstModule === undefined || firstCondition === undefined) {
    throw new Error("missing seed data");
  }
  let state = createEmptyPatientState(1_000);
  state = upsertPocketItem(state, {
    origin: "own",
    ifCondition: "会議の前に手が冷たくなったら",
    thenAction: "温かい飲み物を一口飲む",
    settingTag: "職場",
    pinnedInPocket: true,
  });
  state = upsertPocketItem(state, {
    origin: "own",
    ifCondition: "寝る前に考えが止まらなかったら",
    thenAction: "紙に 1 行だけ書く",
    pinnedInPocket: true,
  });
  const added = addPersonalResource(state, {
    kind: "joy",
    title: "好きな曲の一番だけ聴く",
    whenUseful: "寝る前に考えが止まらないとき",
    fallbackAlternative: "音がつらい日は窓の外を見る",
  });
  if (!added.ok) {
    throw new Error(added.error);
  }
  state = recordTriedMix(added.value, firstModule.id, firstCondition.id, Date.UTC(2026, 11, 13, 5, 0));
  return { state, moduleTitle: firstModule.patientCopy.headline, conditionLabel: firstCondition.label };
};

describe("C-4 the readable memo carries what the shelf shows", () => {
  it("adds the If-Then condition label under its line, and only where one was given", () => {
    const md = buildReadableMarkdownExport(buildState().state);
    const lines = md.split("\n");
    const tagged = lines.findIndex((line) => line.includes("会議の前に手が冷たくなったら"));
    expect(lines[tagged + 1]).toBe("  - 条件ラベル：職場");
    const untagged = lines.findIndex((line) => line.includes("寝る前に考えが止まらなかったら"));
    expect(lines[untagged + 1]?.startsWith("  - 条件ラベル")).toBe(false);
  });

  it("adds the support's fallback with the words the pocket uses", () => {
    const md = buildReadableMarkdownExport(buildState().state);
    expect(md).toContain("- 好きな曲の一番だけ聴く（楽しみ・音楽）：寝る前に考えが止まらないとき\n  - 使いにくい日の代わり：音がつらい日は窓の外を見る");
  });

  it("lists the tried condition mixes by their on-screen names, not their IDs", () => {
    const { state, moduleTitle, conditionLabel } = buildState();
    const md = buildReadableMarkdownExport(state);
    expect(md).toContain("## 試した条件ミックスの控え");
    const mixLine = md.split("\n").find((line) => line.includes(conditionLabel));
    expect(mixLine).toMatch(/^- \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}：/u);
    expect(mixLine).toContain(`${conditionLabel} ×「${moduleTitle}」`);
    expect(md).not.toContain(PATIENT_SCENARIOS.conditions[0]?.id ?? "cond-");
  });

  it("leaves out the mix heading when nothing was tried, and says the own contacts are not in the memo", () => {
    const md = buildReadableMarkdownExport(createEmptyPatientState(1_000));
    expect(md).not.toContain("試した条件ミックス");
    expect(md).toContain("「自分の連絡先」は、このメモには入りません。");
  });
});
