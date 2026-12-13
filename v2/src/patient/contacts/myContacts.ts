/**
 * 支援先の「自分の連絡先」（B-13）。主治医・家族・地域の窓口など、本人があらかじめ決めておいた連絡先を 3 件まで控える。
 * - 保存はこの端末の中だけ。当事者版の保存領域（PATIENT_STORAGE_NAMESPACE）に、記録とは別の鍵で置く。
 *   記録の書き出し・読みやすいメモ・暗号化した控え・同期は記録（PatientStateSnapshot）だけを扱うので、ここには入らない。
 * - 「端末の記録をすべて消す」は保存領域ごと消すので、この控えも一緒に消える。
 * - 医療者版からは読まない（医療者版のコードは patient/ を読み込めない。eslint.config.js と tests/shared/boundary.test.ts）。
 * - 電話は tel: リンクなので、オフラインでも 1 回押すだけでかけられる。
 */
import { telHref } from "../../adapters/externalLinkAdapter.ts";
import type { StorageAdapter, StorageResult } from "../../adapters/storageAdapter.ts";
import { err, ok, type Result } from "../../shared/result.ts";

export const MY_CONTACTS_STORAGE_KEY = "my-contacts-v1";
/** 控えられる件数（多すぎると、つらいときに選べない） */
export const MY_CONTACTS_LIMIT = 3;
export const MY_CONTACT_WHO_MAX = 40;
export const MY_CONTACT_TEL_MAX = 24;
export const MY_CONTACT_NOTE_MAX = 60;

export interface MyContact {
  readonly id: string;
  /** だれ・どこ（例：主治医（○○クリニック）・家族・市の保健センター） */
  readonly who: string;
  /** 書いたままの見た目の番号（全角は半角にそろえる）。電話のリンクは表示のたびに作る */
  readonly tel: string;
  /** メモ（受付時間など。空でもよい） */
  readonly note: string;
}

export interface MyContactInput {
  readonly who: string;
  readonly tel: string;
  readonly note: string;
}

export const EMPTY_MY_CONTACT_INPUT: MyContactInput = { who: "", tel: "", note: "" };

export type MyContactProblem = "who_missing" | "tel_missing" | "tel_invalid";

interface StoredMyContacts {
  readonly version: 1;
  readonly contacts: readonly MyContact[];
}

/** 前後の空白を除き、続いた空白を 1 つにする（書いた文字はそのまま。全角のかっこなども変えない） */
const squeeze = (text: string, max: number): string => text.replace(/\s+/gu, " ").trim().slice(0, max);

/** 電話をかけられる番号か（3〜15 桁。ハイフン・かっこ・空白・全角は可。# で始まる短縮ダイヤルは、自分の連絡先には使わない） */
export function isCallableNumber(tel: string): boolean {
  return telHref(tel).ok && !tel.normalize("NFKC").trim().startsWith("#");
}

/** 入力を確かめ、控えられる形（前後の空白を除き、番号の全角を半角にそろえる）にする。足りないところは、すべて返す。 */
export function checkMyContactInput(input: MyContactInput): Result<MyContactInput, readonly MyContactProblem[]> {
  const who = squeeze(input.who, MY_CONTACT_WHO_MAX);
  // 番号だけは、全角の数字やハイフンを半角にそろえる（見た目の番号と、電話のリンクを合わせるため）
  const tel = squeeze(input.tel.normalize("NFKC"), MY_CONTACT_TEL_MAX);
  const note = squeeze(input.note, MY_CONTACT_NOTE_MAX);
  const problems: MyContactProblem[] = [];
  if (who === "") {
    problems.push("who_missing");
  }
  if (tel === "") {
    problems.push("tel_missing");
  } else if (!isCallableNumber(tel)) {
    problems.push("tel_invalid");
  }
  return problems.length > 0 ? err(problems) : ok({ who, tel, note });
}

/** 足りないところを、1 文で伝える（入力欄の下に出す）。 */
export function describeMyContactProblems(problems: readonly MyContactProblem[]): string {
  const whoMissing = problems.includes("who_missing");
  const telMissing = problems.includes("tel_missing");
  if (whoMissing && telMissing) {
    return "「だれ・どこ」と「電話番号」が、まだ空です。両方を書くと控えられます。";
  }
  const sentences: string[] = [];
  if (whoMissing) {
    sentences.push("「だれ・どこ」が、まだ空です（例：主治医、家族、市の保健センター）。");
  }
  if (telMissing) {
    sentences.push("「電話番号」が、まだ空です。");
  }
  if (problems.includes("tel_invalid")) {
    sentences.push("電話番号は、数字 3〜15 桁で書いてください（ハイフンやかっこは入れても大丈夫です）。");
  }
  return sentences.join("");
}

let idCounter = 0;
/** 端末の中だけで使う ID（外へは出さない） */
export function makeMyContactId(nowMs: number = Date.now()): string {
  idCounter += 1;
  return `contact-${String(nowMs)}-${String(idCounter)}`;
}

export type MyContactsChange = Result<readonly MyContact[], "limit_reached" | "not_found">;

/** 1 件足す（3 件までに収める）。入力は checkMyContactInput を通したもの。 */
export function addMyContact(contacts: readonly MyContact[], input: MyContactInput, id: string): MyContactsChange {
  if (contacts.length >= MY_CONTACTS_LIMIT) {
    return err("limit_reached");
  }
  return ok([...contacts, { id, ...input }]);
}

/** 1 件を直す（並びはそのまま）。 */
export function updateMyContact(contacts: readonly MyContact[], id: string, input: MyContactInput): MyContactsChange {
  if (!contacts.some((contact) => contact.id === id)) {
    return err("not_found");
  }
  return ok(contacts.map((contact) => (contact.id === id ? { id, ...input } : contact)));
}

export interface RemovedMyContact {
  readonly next: readonly MyContact[];
  readonly removed: MyContact;
  /** 元に戻すときに入れ直す位置 */
  readonly index: number;
}

/** 1 件消す。元に戻せるよう、消したものと位置を返す。 */
export function removeMyContact(contacts: readonly MyContact[], id: string): RemovedMyContact | undefined {
  const index = contacts.findIndex((contact) => contact.id === id);
  const removed = contacts[index];
  if (removed === undefined) {
    return undefined;
  }
  return { next: contacts.filter((contact) => contact.id !== id), removed, index };
}

/** 消した 1 件を、元の位置へ戻す（そのあいだに 3 件になっていたら戻さない）。 */
export function restoreMyContact(contacts: readonly MyContact[], removed: MyContact, index: number): MyContactsChange {
  if (contacts.length >= MY_CONTACTS_LIMIT) {
    return err("limit_reached");
  }
  const next = [...contacts];
  next.splice(Math.min(Math.max(index, 0), next.length), 0, removed);
  return ok(next);
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** 保存した値を読む。形の合わない項目は使わない（電話をかけられない番号は出さない）。 */
export function parseStoredMyContacts(value: unknown): readonly MyContact[] {
  if (!isRecord(value) || value["version"] !== 1 || !Array.isArray(value["contacts"])) {
    return [];
  }
  const contacts: MyContact[] = [];
  for (const entry of value["contacts"] as unknown[]) {
    if (!isRecord(entry)) {
      continue;
    }
    const { id, who, tel, note } = entry;
    if (typeof id !== "string" || id === "" || typeof who !== "string" || typeof tel !== "string" || typeof note !== "string") {
      continue;
    }
    const checked = checkMyContactInput({ who, tel, note });
    if (!checked.ok || contacts.some((contact) => contact.id === id)) {
      continue;
    }
    contacts.push({ id, ...checked.value });
    if (contacts.length === MY_CONTACTS_LIMIT) {
      break;
    }
  }
  return contacts;
}

export async function loadMyContacts(storage: StorageAdapter): Promise<StorageResult<readonly MyContact[]>> {
  const res = await storage.get(MY_CONTACTS_STORAGE_KEY);
  return res.ok ? ok(parseStoredMyContacts(res.value)) : res;
}

/** 控えを保存する。0 件になったら、鍵ごと消す（空の箱を残さない）。 */
export function saveMyContacts(storage: StorageAdapter, contacts: readonly MyContact[]): Promise<StorageResult<undefined>> {
  if (contacts.length === 0) {
    return storage.remove(MY_CONTACTS_STORAGE_KEY);
  }
  const stored: StoredMyContacts = { version: 1, contacts: contacts.slice(0, MY_CONTACTS_LIMIT) };
  return storage.set(MY_CONTACTS_STORAGE_KEY, stored);
}
