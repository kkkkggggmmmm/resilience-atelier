/**
 * 支援先の「自分の連絡先」（B-13）。119・110 の欄のすぐ下に置き、控えた連絡先へ 1 回押すだけで電話できるようにする。
 * - 主治医・家族・地域の窓口など、あらかじめ決めておいた連絡先を 3 件まで（myContacts.ts）。
 * - この端末の中だけに保存する。記録の書き出し・暗号化した控え・同期・医療者向けの画面には入らない。
 * - 印刷すると、名前・番号・メモだけが載る（入力欄とボタンは印刷しない）。3 件に満たないぶんは、手で書き込める空欄を印刷する。
 * - 電話は tel: リンクなので、オフラインでもかけられる。
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createIndexedDbStorage, type StorageAdapter } from "../../adapters/storageAdapter.ts";
import { TelLink } from "../../shell/TelLink.tsx";
import { SaveNotice } from "../pocket/SaveNotice.tsx";
import { PATIENT_STORAGE_NAMESPACE } from "../store/patientStore.ts";
import {
  addMyContact,
  checkMyContactInput,
  describeMyContactProblems,
  EMPTY_MY_CONTACT_INPUT,
  loadMyContacts,
  makeMyContactId,
  MY_CONTACT_NOTE_MAX,
  MY_CONTACT_TEL_MAX,
  MY_CONTACT_WHO_MAX,
  MY_CONTACTS_LIMIT,
  removeMyContact,
  restoreMyContact,
  saveMyContacts,
  updateMyContact,
  type MyContact,
  type MyContactInput,
  type MyContactProblem,
} from "./myContacts.ts";

type Editing = { readonly kind: "add" } | { readonly kind: "edit"; readonly id: string };

interface Notice {
  readonly message: string;
  /** 消した直後だけ「元に戻す」を出す */
  readonly undo?: { readonly contact: MyContact; readonly index: number };
}

const EMPTY_NOTICE: Notice = { message: "" };

export const MY_CONTACTS_NOT_SAVED = "この端末には保存できませんでした。ページを閉じると消えるため、紙にも書き写しておくと安心です。";
const LIMIT_MESSAGE = `${String(MY_CONTACTS_LIMIT)} 件まで控えられます。入れかえるときは、どれかを直すか消してください。`;

export interface MyContactsCardProps {
  /** テスト用の差し替え。省略すると、当事者版と同じ端末内の保存領域（PATIENT_STORAGE_NAMESPACE）を使う */
  readonly storage?: StorageAdapter;
}

export function MyContactsCard({ storage: providedStorage }: MyContactsCardProps) {
  const headingId = useId();
  const formTitleId = useId();
  const whoId = useId();
  const telId = useId();
  const noteId = useId();
  const errorId = useId();
  const storage = useMemo(
    () => providedStorage ?? createIndexedDbStorage({ namespace: PATIENT_STORAGE_NAMESPACE }),
    [providedStorage],
  );
  const ownsStorage = providedStorage === undefined;
  useEffect(
    () => () => {
      if (ownsStorage) {
        storage.close();
      }
    },
    [storage, ownsStorage],
  );

  const [contacts, setContacts] = useState<readonly MyContact[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "unavailable">("loading");
  const [editing, setEditing] = useState<Editing | undefined>(undefined);
  const [draft, setDraft] = useState<MyContactInput>(EMPTY_MY_CONTACT_INPUT);
  const [problems, setProblems] = useState<readonly MyContactProblem[]>([]);
  const [notice, setNotice] = useState<Notice>(EMPTY_NOTICE);
  const sectionRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const whoRef = useRef<HTMLInputElement>(null);
  const telRef = useRef<HTMLInputElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  // 押したボタンや欄が描き直しで消えるので、描いたあとに、次に動かす先を探してフォーカスを移す
  const pendingFocus = useRef<(() => HTMLElement | null | undefined) | undefined>(undefined);

  useEffect(() => {
    const find = pendingFocus.current;
    if (find === undefined) {
      return;
    }
    pendingFocus.current = undefined;
    (find() ?? headingRef.current)?.focus();
  });

  useEffect(() => {
    let active = true;
    void loadMyContacts(storage).then((res) => {
      if (!active) {
        return;
      }
      if (res.ok) {
        setContacts(res.value);
        setLoadState("ready");
      } else {
        setLoadState("unavailable");
      }
    });
    return () => {
      active = false;
    };
  }, [storage]);

  /**
   * 画面の控えを変え、この端末へ保存する。知らせの 1 行は書き終わってから出し、保存できなかったときは、そのことも同じ 1 行で伝える（黙って消さない）。
   * focusAfter：知らせを出したあとに移る先（知らせの「元に戻す」など。知らせと同じ描き直しで探す）
   */
  const commit = (
    next: readonly MyContact[],
    message: string,
    undo?: Notice["undo"],
    focusAfter?: () => HTMLElement | null | undefined,
  ): void => {
    setContacts(next);
    const show = (text: string): void => {
      if (focusAfter !== undefined) {
        pendingFocus.current = focusAfter;
      }
      setNotice(undo === undefined ? { message: text } : { message: text, undo });
    };
    if (loadState === "unavailable") {
      show(`${message}${MY_CONTACTS_NOT_SAVED}`);
      return;
    }
    void saveMyContacts(storage, next).then((res) => {
      show(res.ok ? message : `${message}${MY_CONTACTS_NOT_SAVED}`);
    });
  };

  const openForm = (next: Editing, initial: MyContactInput): void => {
    setEditing(next);
    setDraft(initial);
    setProblems([]);
    setNotice(EMPTY_NOTICE);
    pendingFocus.current = () => whoRef.current;
  };

  /** 書きかけをやめて、開いたボタンへ戻る（直すときはその 1 件の「直す」、足すときは「控える」ボタン） */
  const closeForm = (): void => {
    const closing = editing;
    setEditing(undefined);
    setProblems([]);
    setDraft(EMPTY_MY_CONTACT_INPUT);
    pendingFocus.current = () =>
      closing?.kind === "edit"
        ? sectionRef.current?.querySelector<HTMLButtonElement>(`[data-edit-id="${closing.id}"]`)
        : addButtonRef.current;
  };

  const submit = (): void => {
    if (editing === undefined) {
      return;
    }
    const checked = checkMyContactInput(draft);
    if (!checked.ok) {
      const found = checked.error;
      setProblems(found);
      pendingFocus.current = () => (found.includes("who_missing") ? whoRef.current : telRef.current);
      return;
    }
    const input = checked.value;
    const changed =
      editing.kind === "add" ? addMyContact(contacts, input, makeMyContactId()) : updateMyContact(contacts, editing.id, input);
    setEditing(undefined);
    setProblems([]);
    setDraft(EMPTY_MY_CONTACT_INPUT);
    pendingFocus.current = () => headingRef.current;
    if (!changed.ok) {
      setNotice({ message: changed.error === "limit_reached" ? LIMIT_MESSAGE : "直そうとした控えが見つかりませんでした。もう一度お願いします。" });
      return;
    }
    commit(
      changed.value,
      editing.kind === "add"
        ? `「${input.who}」を控えました。番号を押すと、この画面から電話できます。`
        : `「${input.who}」の控えを直しました。`,
    );
  };

  const remove = (contact: MyContact): void => {
    const removed = removeMyContact(contacts, contact.id);
    if (removed === undefined) {
      return;
    }
    if (editing !== undefined) {
      setEditing(undefined);
      setProblems([]);
    }
    // 押した「消す」はなくなるので、知らせが出たら、すぐ下の「元に戻す」へ移る
    commit(removed.next, `「${contact.who}」の控えを消しました。`, { contact: removed.removed, index: removed.index }, () =>
      sectionRef.current?.querySelector<HTMLButtonElement>(".save-notice__action"),
    );
  };

  const undoRemove = (): void => {
    const undo = notice.undo;
    if (undo === undefined) {
      return;
    }
    const restored = restoreMyContact(contacts, undo.contact, undo.index);
    pendingFocus.current = () => headingRef.current;
    if (!restored.ok) {
      setNotice({ message: `${String(MY_CONTACTS_LIMIT)} 件そろっているため、戻せませんでした。どれかを消してから、もう一度書いてください。` });
      return;
    }
    commit(restored.value, `「${undo.contact.who}」の控えを戻しました。`);
  };

  const whoMissing = problems.includes("who_missing");
  const telProblem = problems.includes("tel_missing") || problems.includes("tel_invalid");

  const form =
    editing === undefined ? null : (
      <form
        className="my-contacts__form"
        noValidate
        aria-labelledby={formTitleId}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p id={formTitleId} className="my-contacts__form-title">
          {editing.kind === "add" ? "連絡先を控える" : "控えを直す"}
        </p>
        <div className="patient-field">
          <label htmlFor={whoId}>だれ・どこ</label>
          <input
            ref={whoRef}
            id={whoId}
            type="text"
            value={draft.who}
            maxLength={MY_CONTACT_WHO_MAX}
            autoComplete="off"
            placeholder="例：主治医（○○クリニック）"
            aria-invalid={whoMissing ? true : undefined}
            aria-describedby={whoMissing ? errorId : undefined}
            onChange={(event) => {
              const who = event.target.value;
              setDraft((prev) => ({ ...prev, who }));
              setProblems((prev) => prev.filter((problem) => problem !== "who_missing"));
            }}
          />
        </div>
        <div className="patient-field">
          <label htmlFor={telId}>電話番号</label>
          <input
            ref={telRef}
            id={telId}
            type="tel"
            inputMode="tel"
            value={draft.tel}
            maxLength={MY_CONTACT_TEL_MAX}
            autoComplete="off"
            placeholder="例：03-1234-5678"
            aria-invalid={telProblem ? true : undefined}
            aria-describedby={telProblem ? errorId : undefined}
            onChange={(event) => {
              const tel = event.target.value;
              setDraft((prev) => ({ ...prev, tel }));
              setProblems((prev) => prev.filter((problem) => problem === "who_missing"));
            }}
          />
        </div>
        <div className="patient-field">
          <label htmlFor={noteId}>メモ（なくてもかまいません）</label>
          <input
            id={noteId}
            type="text"
            value={draft.note}
            maxLength={MY_CONTACT_NOTE_MAX}
            autoComplete="off"
            placeholder="例：平日 9〜17 時。夜は留守番電話"
            onChange={(event) => {
              const note = event.target.value;
              setDraft((prev) => ({ ...prev, note }));
            }}
          />
        </div>
        {problems.length > 0 ? (
          <p className="patient-error" id={errorId} role="alert">
            {describeMyContactProblems(problems)}
          </p>
        ) : null}
        <div className="my-contacts__buttons">
          <button type="submit" className="my-contacts__button my-contacts__button--primary">
            {editing.kind === "add" ? "控える" : "直した内容で控える"}
          </button>
          <button type="button" className="my-contacts__button" onClick={closeForm}>
            やめる
          </button>
        </div>
      </form>
    );

  const atLimit = contacts.length >= MY_CONTACTS_LIMIT;
  const blankRows = Math.max(MY_CONTACTS_LIMIT - contacts.length, 0);

  return (
    <section ref={sectionRef} className={contacts.length === 0 ? "my-contacts is-empty" : "my-contacts"} aria-labelledby={headingId}>
      <div className="my-contacts__head">
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          自分の連絡先
        </h2>
        <span className="patient-chip patient-chip--personal my-contacts__chip">この端末の中だけ</span>
      </div>
      {contacts.length === 0 ? (
        <p className="my-contacts__lead">
          主治医や家族、地域の窓口など、あらかじめ決めておいた連絡先を {MY_CONTACTS_LIMIT} 件まで控えておけます。控えると、ここから 1
          回押すだけで電話できます。
        </p>
      ) : (
        <ul className="support-entries my-contacts__list">
          {contacts.map((contact) =>
            editing?.kind === "edit" && editing.id === contact.id ? (
              <li key={contact.id} className="support-entry">
                {form}
              </li>
            ) : (
              <li key={contact.id} className="support-entry">
                <h3>{contact.who}</h3>
                <div className="support-entry__contact">
                  <TelLink number={contact.tel} label={contact.who} className="support-tel" />
                </div>
                {contact.note !== "" ? <p className="support-hours">{contact.note}</p> : null}
                <div className="my-contacts__item-actions">
                  <button
                    type="button"
                    className="my-contacts__quiet"
                    data-edit-id={contact.id}
                    aria-label={`「${contact.who}」の控えを直す`}
                    onClick={() => {
                      openForm({ kind: "edit", id: contact.id }, { who: contact.who, tel: contact.tel, note: contact.note });
                    }}
                  >
                    直す
                  </button>
                  <button
                    type="button"
                    className="my-contacts__quiet"
                    aria-label={`「${contact.who}」の控えを消す`}
                    onClick={() => {
                      remove(contact);
                    }}
                  >
                    消す
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {/* 印刷したときだけ出す、手で書き込める空欄（3 件に満たないぶん） */}
      {blankRows > 0 ? (
        <ul className="my-contacts__blanks" aria-hidden="true">
          {Array.from({ length: blankRows }, (_, row) => (
            <li key={`blank-${String(row)}`}>
              <span>だれ・どこ</span>
              <span>電話</span>
            </li>
          ))}
        </ul>
      ) : null}
      {editing?.kind === "add" ? form : null}
      {loadState !== "loading" && editing === undefined ? (
        <div className="my-contacts__controls">
          {atLimit ? (
            <p className="my-contacts__limit">{LIMIT_MESSAGE}</p>
          ) : (
            <button
              ref={addButtonRef}
              type="button"
              className="my-contacts__button"
              onClick={() => {
                openForm({ kind: "add" }, EMPTY_MY_CONTACT_INPUT);
              }}
            >
              {contacts.length === 0
                ? "連絡先を控える"
                : `もう 1 件控える（あと ${String(MY_CONTACTS_LIMIT - contacts.length)} 件）`}
            </button>
          )}
        </div>
      ) : null}
      <SaveNotice
        message={notice.message}
        {...(notice.undo === undefined ? {} : { actionLabel: "元に戻す", onAction: undoRemove })}
      />
      <p className="my-contacts__privacy">
        この端末の中だけに保存します。記録の書き出し・同期・医療者向けの画面には入りません。
        {loadState === "unavailable" ? MY_CONTACTS_NOT_SAVED : ""}
      </p>
    </section>
  );
}
