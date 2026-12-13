/**
 * 棚の「読みやすいメモとして保存」で書き出す平文メモ（Markdown）。
 * - 棚の画面に出している記録は、メモにも同じ言葉で入れる（C-4）：
 *   If-Then の条件ラベル、支えの「使いにくい日の代わり」、試した条件ミックスの控え。
 * - 支援先の「自分の連絡先」は記録（PatientStateSnapshot）とは別に置いているので、このメモには入らない（B-13）。
 */
import type { PatientStateSnapshot } from "../model/types.ts";
import { PATIENT_MODULES, PATIENT_SCENARIOS, PERSONAL_RESOURCE_KIND_LABELS } from "../patientData.ts";

/** 教材の ID から、当事者向けの題（画面に出す名前）を引く */
export const MODULE_TITLE_BY_ID: ReadonlyMap<string, string> = new Map(
  PATIENT_MODULES.map((mod) => [mod.id, mod.patientCopy.headline]),
);
/** 条件ミックスの条件 ID から、画面に出す名前を引く */
export const CONDITION_LABEL_BY_ID: ReadonlyMap<string, string> = new Map(
  PATIENT_SCENARIOS.conditions.map((cond) => [cond.id, cond.label]),
);

export function formatLocalTimestamp(ms: number): string {
  try {
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const h = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${String(y)}/${m}/${day} ${h}:${min}`;
  } catch {
    return "";
  }
}

export function buildReadableMarkdownExport(state: PatientStateSnapshot): string {
  const lines: string[] = [
    "# レジリエンス・アトリエ 手元の控え（端末内書き出し）",
    "",
    "※ このファイルは端末内の記録を読みやすく書き出した平文メモです。共有端末への保存や送信にはご注意ください。",
    "※ 支援先の画面に控えた「自分の連絡先」は、このメモには入りません。",
    "",
  ];
  if (state.clinicLine !== undefined) {
    lines.push("## 診察で見せる一行", `- ${state.clinicLine.text}`);
    if (state.clinicLine.contextNote !== undefined) {
      lines.push(`  - 補足：${state.clinicLine.contextNote}`);
    }
    lines.push("");
  }
  lines.push("## If-Then ポケット・棚の控え");
  if (state.pocketItems.length === 0) {
    lines.push("- まだ登録はありません。");
  } else {
    for (const item of state.pocketItems) {
      const place = item.pinnedInPocket ? "ポケット" : "棚";
      lines.push(`- [${place}] もし「${item.ifCondition}」→ まず「${item.thenAction}」`);
      if (item.settingTag !== undefined) {
        lines.push(`  - 条件ラベル：${item.settingTag}`);
      }
    }
  }
  lines.push("", "## 私を支えるもの");
  if (state.personalResources.length === 0) {
    lines.push("- まだ登録はありません。");
  } else {
    for (const res of state.personalResources) {
      lines.push(`- ${res.title}（${PERSONAL_RESOURCE_KIND_LABELS[res.kind]}）：${res.whenUseful}`);
      if (res.fallbackAlternative !== undefined) {
        lines.push(`  - 使いにくい日の代わり：${res.fallbackAlternative}`);
      }
    }
  }
  if (state.recoveryRecords.length > 0) {
    lines.push("", "## 休んだ記録（回復セッション）");
    for (const rec of state.recoveryRecords) {
      lines.push(`- ${formatLocalTimestamp(rec.completedAt)}：${rec.note}`);
    }
  }
  if (state.triedMixes.length > 0) {
    lines.push("", "## 試した条件ミックスの控え");
    for (const mix of state.triedMixes) {
      const condition = CONDITION_LABEL_BY_ID.get(mix.conditionId) ?? mix.conditionId;
      const title = MODULE_TITLE_BY_ID.get(mix.moduleId) ?? mix.moduleId;
      lines.push(`- ${formatLocalTimestamp(mix.notedAt)}：${condition} ×「${title}」`);
    }
  }
  return lines.join("\n");
}
