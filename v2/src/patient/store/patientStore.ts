/**
 * 当事者版のローカルファースト永続化ストア（storageAdapter.ts / IndexedDB 経由）。
 * - 初回からログイン・アカウント登録なしで全基本機能（If-Then ポケット・PersonalResource・診察一行・回復記録）を保持する。
 * - ポケットのピン上限（推奨 3 件）を超えた場合、古いピンは消去せず「棚」へ静かに移す（壊れない蓄積）。
 * - 端末保存ができない環境では黙って捨てず、StorageResult の失敗をそのまま画面へ伝える。
 */
import type { StorageAdapter, StorageResult } from "../../adapters/storageAdapter.ts";
import { isBlank, isRecord } from "../../shared/guards.ts";
import type { PersonalResource, PersonalResourceKind } from "../../shared/ontology.ts";
import { err, ok, type Result } from "../../shared/result.ts";
import { validatePersonalResourceBoundary } from "../../shared/validators.ts";
import {
  RECOMMENDED_POCKET_PIN_LIMIT,
  type CopyTone,
  type IfThenPocketItem,
  type PatientStateSnapshot,
  type StudioGear,
} from "../model/types.ts";

/**
 * 当事者版の端末内の保存領域。記録（PATIENT_STATE_STORAGE_KEY）と、支援先に控えた「自分の連絡先」（contacts/myContacts.ts）が同じ領域に入り、
 * 「端末の記録をすべて消す」（clearPatientState）は、この領域ごと消す。
 */
export const PATIENT_STORAGE_NAMESPACE = "patient-studio";
export const PATIENT_STATE_STORAGE_KEY = "patient-studio-state-v1";

export function createEmptyPatientState(nowMs: number = Date.now()): PatientStateSnapshot {
  return {
    schemaVersion: 1,
    pocketItems: [],
    personalResources: [],
    recoveryRecords: [],
    triedMixes: [],
    preferences: {
      tone: "friendly",
      soundOptIn: false,
      selectedSettingTags: [],
    },
    updatedAt: nowMs,
  };
}

function makeId(prefix: string, nowMs: number): string {
  const rand = Math.floor(Math.random() * 1_000_000)
    .toString(36)
    .padStart(4, "0");
  return `${prefix}-${String(nowMs)}-${rand}`;
}

/**
 * 推奨ピン上限（3 件）を超えた分は削除せず棚（pinnedInPocket: false）へ移す。
 * 移した一文も返す。画面で「棚へしまいました」と知らせ、戻せるようにするため（黙って移さない・B-10）。
 */
function applySoftPinLimit(items: readonly IfThenPocketItem[]): {
  readonly items: readonly IfThenPocketItem[];
  readonly moved: readonly IfThenPocketItem[];
} {
  const pinned = items
    .filter((item) => item.pinnedInPocket)
    .sort((left, right) => right.updatedAt - left.updatedAt);
  if (pinned.length <= RECOMMENDED_POCKET_PIN_LIMIT) {
    return { items, moved: [] };
  }
  const keepPinned = new Set(pinned.slice(0, RECOMMENDED_POCKET_PIN_LIMIT).map((item) => item.id));
  const moved: IfThenPocketItem[] = [];
  const next = items.map((item) => {
    if (!item.pinnedInPocket || keepPinned.has(item.id)) return item;
    const shelved = { ...item, pinnedInPocket: false };
    moved.push(shelved);
    return shelved;
  });
  return { items: next, moved };
}

function enforceSoftPinLimit(items: readonly IfThenPocketItem[]): readonly IfThenPocketItem[] {
  return applySoftPinLimit(items).items;
}

/** 同じ「もし」と「まず」の一文を探す（前後の空白は除いて比べる。条件ラベルの違いは問わない）。 */
export function findSamePocketItem(
  items: readonly IfThenPocketItem[],
  ifCondition: string,
  thenAction: string,
): IfThenPocketItem | undefined {
  const ifTrimmed = ifCondition.trim();
  const thenTrimmed = thenAction.trim();
  return items.find((item) => item.ifCondition === ifTrimmed && item.thenAction === thenTrimmed);
}

export interface UpsertPocketInput {
  readonly id?: string;
  readonly origin: "module_derived" | "own";
  readonly sourceModuleId?: string;
  readonly ifCondition: string;
  readonly thenAction: string;
  readonly settingTag?: string;
  readonly pinnedInPocket: boolean;
}

/**
 * 保存して、何が起きたかも返す（B-10：押しても無反応・二重保存・黙った移動をなくすため）。
 * - empty：「もし」か「まず」が空なので保存しなかった
 * - added：新しく入れた／updated：既存の一文（id 指定）を書き換えた
 * - already_saved：同じ一文がもうある（二重には入れない）
 * - back_from_shelf：棚にあった同じ一文を、ポケットへ戻した
 */
export type PocketSaveOutcome = "empty" | "added" | "updated" | "already_saved" | "back_from_shelf";

export interface PocketSaveResult {
  readonly next: PatientStateSnapshot;
  readonly outcome: PocketSaveOutcome;
  /** 保存した（またはすでにあった）一文。保存しなかったときは undefined */
  readonly saved: IfThenPocketItem | undefined;
  /** 手元の上限（3 件）を超えたため、棚へしまった一文（ないときは空） */
  readonly movedToShelf: readonly IfThenPocketItem[];
}

export function savePocketItem(state: PatientStateSnapshot, input: UpsertPocketInput, nowMs: number = Date.now()): PocketSaveResult {
  const ifCondition = input.ifCondition.trim();
  const thenAction = input.thenAction.trim();
  if (ifCondition === "" || thenAction === "") {
    return { next: state, outcome: "empty", saved: undefined, movedToShelf: [] };
  }

  // 新しく入れる一文が、もうポケットか棚にあるときは二重に入れない（B-10）
  if (input.id === undefined) {
    const same = findSamePocketItem(state.pocketItems, ifCondition, thenAction);
    if (same !== undefined) {
      if (same.pinnedInPocket || !input.pinnedInPocket) {
        return { next: state, outcome: "already_saved", saved: same, movedToShelf: [] };
      }
      const revived: IfThenPocketItem = { ...same, pinnedInPocket: true, updatedAt: nowMs };
      const limited = applySoftPinLimit(state.pocketItems.map((item) => (item.id === same.id ? revived : item)));
      return {
        next: { ...state, pocketItems: limited.items, updatedAt: nowMs },
        outcome: "back_from_shelf",
        saved: revived,
        movedToShelf: limited.moved,
      };
    }
  }

  const settingTag = input.settingTag?.trim();
  const nextItem: IfThenPocketItem = {
    id: input.id ?? makeId("ifthen", nowMs),
    origin: input.origin,
    ...(input.sourceModuleId === undefined ? {} : { sourceModuleId: input.sourceModuleId }),
    ifCondition,
    thenAction,
    ...(settingTag === undefined || settingTag === "" ? {} : { settingTag }),
    pinnedInPocket: input.pinnedInPocket,
    updatedAt: nowMs,
  };

  const exists = state.pocketItems.some((item) => item.id === nextItem.id);
  const merged = exists
    ? state.pocketItems.map((item) => (item.id === nextItem.id ? nextItem : item))
    : [nextItem, ...state.pocketItems];
  const limited = applySoftPinLimit(merged);

  return {
    next: { ...state, pocketItems: limited.items, updatedAt: nowMs },
    outcome: exists ? "updated" : "added",
    saved: nextItem,
    movedToShelf: limited.moved,
  };
}

export function upsertPocketItem(state: PatientStateSnapshot, input: UpsertPocketInput, nowMs: number = Date.now()): PatientStateSnapshot {
  return savePocketItem(state, input, nowMs).next;
}

/** ピン留めを切り替え、上限で棚へしまった一文があれば、それも返す（B-10）。 */
export function togglePocketPinWithReport(
  state: PatientStateSnapshot,
  id: string,
  nowMs: number = Date.now(),
): { readonly next: PatientStateSnapshot; readonly movedToShelf: readonly IfThenPocketItem[] } {
  const updated = state.pocketItems.map((item) =>
    item.id === id ? { ...item, pinnedInPocket: !item.pinnedInPocket, updatedAt: nowMs } : item,
  );
  const limited = applySoftPinLimit(updated);
  return { next: { ...state, pocketItems: limited.items, updatedAt: nowMs }, movedToShelf: limited.moved };
}

export function togglePocketPin(state: PatientStateSnapshot, id: string, nowMs: number = Date.now()): PatientStateSnapshot {
  return togglePocketPinWithReport(state, id, nowMs).next;
}

/**
 * 上限で棚へしまった一文を手元へ戻し、代わりに、いま入れた一文を棚へ置く（どちらも消さない・B-10「戻す」）。
 * そのあいだに消した・動かしたなどで前提が変わっていたら、何もしない。
 */
export function swapBackIntoPocket(
  state: PatientStateSnapshot,
  shelvedId: string,
  newId: string,
  nowMs: number = Date.now(),
): PatientStateSnapshot {
  const shelved = state.pocketItems.find((item) => item.id === shelvedId);
  const added = state.pocketItems.find((item) => item.id === newId);
  if (shelved === undefined || added === undefined || shelved.pinnedInPocket || !added.pinnedInPocket) {
    return state;
  }
  const swapped = state.pocketItems.map((item) => {
    if (item.id === shelvedId) return { ...item, pinnedInPocket: true, updatedAt: nowMs };
    if (item.id === newId) return { ...item, pinnedInPocket: false, updatedAt: nowMs };
    return item;
  });
  return { ...state, pocketItems: enforceSoftPinLimit(swapped), updatedAt: nowMs };
}

export function removePocketItem(state: PatientStateSnapshot, id: string, nowMs: number = Date.now()): PatientStateSnapshot {
  return {
    ...state,
    pocketItems: state.pocketItems.filter((item) => item.id !== id),
    updatedAt: nowMs,
  };
}

/** 消した 1 件と、そのときの位置（「元に戻す」で、その 1 件だけを戻すため・A-6）。 */
export interface DeletedPocketItem {
  readonly item: IfThenPocketItem;
  readonly index: number;
  /** すぐ前にあった項目の id（先頭だったときは undefined） */
  readonly previousId: string | undefined;
}

/** 1 件を消し、元に戻すための情報も返す。見つからないときは何もしない。 */
export function removePocketItemWithUndo(
  state: PatientStateSnapshot,
  id: string,
  nowMs: number = Date.now(),
): { readonly next: PatientStateSnapshot; readonly deleted: DeletedPocketItem | undefined } {
  const index = state.pocketItems.findIndex((item) => item.id === id);
  const item = state.pocketItems[index];
  if (index < 0 || item === undefined) {
    return { next: state, deleted: undefined };
  }
  return {
    next: removePocketItem(state, id, nowMs),
    deleted: { item, index, previousId: index === 0 ? undefined : state.pocketItems[index - 1]?.id },
  };
}

/**
 * 消した 1 件だけを、消したときの位置（すぐ前にあった項目のうしろ）へ戻す。
 * 「消す直前の全体」に戻すと、そのあいだのほかの変更まで巻き戻るため、1 件だけを差し戻す。
 * 同じ id がもうあるときは何もしない。
 */
export function restorePocketItem(
  state: PatientStateSnapshot,
  deleted: DeletedPocketItem,
  nowMs: number = Date.now(),
): PatientStateSnapshot {
  if (state.pocketItems.some((existing) => existing.id === deleted.item.id)) {
    return state;
  }
  const previousAt =
    deleted.previousId === undefined ? -1 : state.pocketItems.findIndex((existing) => existing.id === deleted.previousId);
  const at =
    deleted.previousId === undefined
      ? 0
      : previousAt >= 0
        ? previousAt + 1
        : Math.min(Math.max(deleted.index, 0), state.pocketItems.length);
  const merged = [...state.pocketItems.slice(0, at), deleted.item, ...state.pocketItems.slice(at)];
  return {
    ...state,
    pocketItems: enforceSoftPinLimit(merged),
    updatedAt: nowMs,
  };
}

export interface AddPersonalResourceInput {
  readonly id?: string;
  readonly kind: PersonalResourceKind;
  readonly title: string;
  readonly whenUseful: string;
  readonly fallbackAlternative?: string;
}

export function addPersonalResource(
  state: PatientStateSnapshot,
  input: AddPersonalResourceInput,
  nowMs: number = Date.now(),
): Result<PatientStateSnapshot, string> {
  const fallback = input.fallbackAlternative?.trim();
  const candidate: PersonalResource = {
    id: input.id ?? makeId("res", nowMs),
    origin: "personal_resource",
    kind: input.kind,
    title: input.title.trim(),
    whenUseful: input.whenUseful.trim(),
    ...(fallback === undefined || fallback === "" ? {} : { fallbackAlternative: fallback }),
    updatedAt: nowMs,
  };
  // 空の欄は、画面の欄の名前で知らせる（開発用の項目名「title」などを当事者に見せない・B-1）
  if (candidate.title === "") {
    return err("「支えの名前」を入れてください（例：好きな曲、駅裏の静かなベンチ）。");
  }
  if (candidate.whenUseful === "") {
    return err("「いつ・どんなときに助かるか」を入れてください。");
  }
  const issues = validatePersonalResourceBoundary(candidate);
  if (issues.length > 0) {
    return err("入力内容を確かめてください。");
  }
  const exists = state.personalResources.some((item) => item.id === candidate.id);
  const nextResources = exists
    ? state.personalResources.map((item) => (item.id === candidate.id ? candidate : item))
    : [candidate, ...state.personalResources];

  return ok({
    ...state,
    personalResources: nextResources,
    updatedAt: nowMs,
  });
}

export function removePersonalResource(state: PatientStateSnapshot, id: string, nowMs: number = Date.now()): PatientStateSnapshot {
  return {
    ...state,
    personalResources: state.personalResources.filter((item) => item.id !== id),
    updatedAt: nowMs,
  };
}

export function saveClinicLine(
  state: PatientStateSnapshot,
  text: string,
  contextNote: string | undefined,
  nowMs: number = Date.now(),
): PatientStateSnapshot {
  const trimmed = text.trim();
  if (trimmed === "") {
    return state;
  }
  const note = contextNote?.trim();
  return {
    ...state,
    clinicLine: {
      text: trimmed,
      ...(note === undefined || note === "" ? {} : { contextNote: note }),
      updatedAt: nowMs,
    },
    updatedAt: nowMs,
  };
}

export function clearClinicLine(state: PatientStateSnapshot, nowMs: number = Date.now()): PatientStateSnapshot {
  return {
    schemaVersion: state.schemaVersion,
    pocketItems: state.pocketItems,
    personalResources: state.personalResources,
    recoveryRecords: state.recoveryRecords,
    triedMixes: state.triedMixes,
    preferences: state.preferences,
    ...(state.lastVisitAt === undefined ? {} : { lastVisitAt: state.lastVisitAt }),
    updatedAt: nowMs,
  };
}

export function recordRecoverySession(state: PatientStateSnapshot, note: string, nowMs: number = Date.now()): PatientStateSnapshot {
  const trimmed = note.trim() === "" ? "今日は休むことを選んだ" : note.trim();
  return {
    ...state,
    recoveryRecords: [{ id: makeId("rec", nowMs), note: trimmed, completedAt: nowMs }, ...state.recoveryRecords],
    updatedAt: nowMs,
  };
}

export function recordTriedMix(
  state: PatientStateSnapshot,
  moduleId: string,
  conditionId: string,
  nowMs: number = Date.now(),
): PatientStateSnapshot {
  const already = state.triedMixes.some((entry) => entry.moduleId === moduleId && entry.conditionId === conditionId);
  if (already) {
    return state;
  }
  return {
    ...state,
    triedMixes: [{ id: makeId("mix", nowMs), moduleId, conditionId, notedAt: nowMs }, ...state.triedMixes],
    updatedAt: nowMs,
  };
}

export function updatePreferences(
  state: PatientStateSnapshot,
  patch: Partial<{ readonly tone: CopyTone; readonly soundOptIn: boolean; readonly preferredGear: StudioGear }>,
  nowMs: number = Date.now(),
): PatientStateSnapshot {
  return {
    ...state,
    preferences: {
      ...state.preferences,
      ...patch,
    },
    updatedAt: nowMs,
  };
}

export function parsePatientStateSnapshot(raw: unknown, fallbackNowMs: number = Date.now()): PatientStateSnapshot | undefined {
  if (!isRecord(raw) || raw.schemaVersion !== 1) {
    return undefined;
  }
  if (!Array.isArray(raw.pocketItems) || !Array.isArray(raw.personalResources)) {
    return undefined;
  }
  const prefsRaw = isRecord(raw.preferences) ? raw.preferences : {};
  const tone: CopyTone =
    prefsRaw.tone === "calm" || prefsRaw.tone === "smart" || prefsRaw.tone === "friendly" ? prefsRaw.tone : "friendly";
  const preferredGear: StudioGear | undefined =
    prefsRaw.preferredGear === "practice" || prefsRaw.preferredGear === "tune" || prefsRaw.preferredGear === "recovery"
      ? prefsRaw.preferredGear
      : undefined;

  const validResources = raw.personalResources.filter(
    (entry): entry is PersonalResource => validatePersonalResourceBoundary(entry).length === 0,
  );
  const validPocket = raw.pocketItems.filter(
    (entry): entry is IfThenPocketItem =>
      isRecord(entry) &&
      typeof entry.id === "string" &&
      !isBlank(entry.ifCondition) &&
      !isBlank(entry.thenAction) &&
      typeof entry.pinnedInPocket === "boolean" &&
      typeof entry.updatedAt === "number",
  );

  const clinicLineRaw = isRecord(raw.clinicLine) && !isBlank(raw.clinicLine.text) ? raw.clinicLine : undefined;
  const recoveryRecords = Array.isArray(raw.recoveryRecords)
    ? raw.recoveryRecords.filter(
        (item): item is PatientStateSnapshot["recoveryRecords"][number] =>
          isRecord(item) && typeof item.id === "string" && typeof item.note === "string" && typeof item.completedAt === "number",
      )
    : [];
  const triedMixes = Array.isArray(raw.triedMixes)
    ? raw.triedMixes.filter(
        (item): item is PatientStateSnapshot["triedMixes"][number] =>
          isRecord(item) && typeof item.id === "string" && typeof item.moduleId === "string" && typeof item.conditionId === "string",
      )
    : [];

  return {
    schemaVersion: 1,
    pocketItems: validPocket,
    personalResources: validResources,
    ...(clinicLineRaw === undefined
      ? {}
      : {
          clinicLine: {
            text: String(clinicLineRaw.text),
            ...(typeof clinicLineRaw.contextNote === "string" && clinicLineRaw.contextNote !== ""
              ? { contextNote: clinicLineRaw.contextNote }
              : {}),
            updatedAt: typeof clinicLineRaw.updatedAt === "number" ? clinicLineRaw.updatedAt : fallbackNowMs,
          },
        }),
    recoveryRecords,
    triedMixes,
    preferences: {
      tone,
      soundOptIn: prefsRaw.soundOptIn === true,
      ...(preferredGear === undefined ? {} : { preferredGear }),
      selectedSettingTags: Array.isArray(prefsRaw.selectedSettingTags)
        ? prefsRaw.selectedSettingTags.filter((tag): tag is string => typeof tag === "string")
        : [],
    },
    ...(typeof raw.lastVisitAt === "number" ? { lastVisitAt: raw.lastVisitAt } : {}),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : fallbackNowMs,
  };
}

export async function loadPatientState(storage: StorageAdapter, nowMs: number = Date.now()): Promise<StorageResult<PatientStateSnapshot>> {
  const res = await storage.get(PATIENT_STATE_STORAGE_KEY);
  if (!res.ok) {
    return res;
  }
  if (res.value === undefined) {
    return ok(createEmptyPatientState(nowMs));
  }
  const parsed = parsePatientStateSnapshot(res.value, nowMs);
  return ok(parsed ?? createEmptyPatientState(nowMs));
}

/**
 * 端末にある記録を、そのまま読む（記録がないとき、または読めない形のときは undefined）。
 * 保存の前の読み直し（2 つのタブの上書き防止・A-6）に使う。
 */
export async function readStoredPatientState(
  storage: StorageAdapter,
  nowMs: number = Date.now(),
): Promise<StorageResult<PatientStateSnapshot | undefined>> {
  const res = await storage.get(PATIENT_STATE_STORAGE_KEY);
  if (!res.ok) {
    return res;
  }
  if (res.value === undefined) {
    return ok(undefined);
  }
  return ok(parsePatientStateSnapshot(res.value, nowMs));
}

/** 端末に記録がないときの目印。 */
export const NOTHING_STORED_FINGERPRINT = "nothing-stored";

function stableStringify(value: unknown): string {
  if (value === undefined) {
    return "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry: unknown) => stableStringify(entry)).join(",")}]`;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * 記録の中身の目印（2 つのタブの上書き防止・A-6）。
 * 開いた時刻（lastVisitAt）と全体の更新時刻（updatedAt）は、中身が同じでも開くたびに変わるので除く。
 * このタブが最後に読んだ・書いた目印と、保存の直前に読み直した目印が違えば、別のタブが書いたと分かる。
 */
export function fingerprintPatientState(state: PatientStateSnapshot | undefined): string {
  if (state === undefined) {
    return NOTHING_STORED_FINGERPRINT;
  }
  return stableStringify({ ...state, lastVisitAt: undefined, updatedAt: undefined });
}

export function savePatientState(storage: StorageAdapter, state: PatientStateSnapshot): Promise<StorageResult<undefined>> {
  return storage.set(PATIENT_STATE_STORAGE_KEY, state);
}

export function clearPatientState(storage: StorageAdapter): Promise<StorageResult<undefined>> {
  return storage.clear();
}

export function exportPatientStateJson(state: PatientStateSnapshot): string {
  return JSON.stringify(state, null, 2);
}
