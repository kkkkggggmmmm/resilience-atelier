/**
 * 空間 1：今すぐポケット（spec/SPEC-patient-skill-studio.md 第 2 節・第 3 節）。
 * - 余力ゼロ〜低でも無入力・1 タップで使える定型一文（初回 30 秒 Aha）と保存済み If-Then（推奨最大 3 枠）。
 * - 1 タップコピー・静かな全画面読み上げ・インライン編集・削除時の 5 秒「元に戻す」を備える。
 * - 「私を支えるもの」は origin: "personal_resource" を明示ラベルで視覚区別し、外部へ一切送信しない。
 * - 「診察で見せる一行」と「支援先」への 1 タップ導線を常設する。
 */
import { useEffect, useId, useRef, useState } from "react";
import { PERSONAL_RESOURCE_KINDS, type PersonalResourceKind } from "../../shared/ontology.ts";
import { copyTextToClipboard } from "../../shell/clipboard.ts";
import { IconCheck, IconCopy, IconExpand, IconPhone } from "../../shell/icons.tsx";
import { useModalFocus } from "../../shell/useModalFocus.ts";
import {
  RECOMMENDED_POCKET_PIN_LIMIT,
  type IfThenPocketItem,
  type PatientStateSnapshot,
  type ToneVariantCopy,
} from "../model/types.ts";
import { PATIENT_SCENARIOS, PERSONAL_RESOURCE_KIND_LABELS } from "../patientData.ts";
import {
  addPersonalResource,
  clearClinicLine,
  removePersonalResource,
  removePocketItemWithUndo,
  restorePocketItem,
  saveClinicLine,
  savePocketItem,
  swapBackIntoPocket,
  togglePocketPin,
  upsertPocketItem,
  type DeletedPocketItem,
} from "../store/patientStore.ts";
import { describeNotSaved, FAILURE_SHOWN_NEAR_ACTION, isNotSavedMessage, type RequestSave } from "../store/saveOutcome.ts";
import { ClinicLineCard } from "./ClinicLineCard.tsx";
import {
  describePocketSave,
  SaveNotice,
  shelvedSwapOf,
  SWAPPED_BACK_MESSAGE,
  type ShelvedSwap,
} from "./SaveNotice.tsx";

/** 空のまま保存しようとした欄（B-10：押しても無反応にしない）。 */
interface MissingFields {
  readonly ifText: boolean;
  readonly thenText: boolean;
}

const NO_MISSING: MissingFields = { ifText: false, thenText: false };

const findMissing = (ifText: string, thenText: string): MissingFields => ({
  ifText: ifText.trim() === "",
  thenText: thenText.trim() === "",
});

const hasMissing = (missing: MissingFields): boolean => missing.ifText || missing.thenText;

/** どの欄が空かを 1 行で言う。 */
const describeMissing = (missing: MissingFields): string => {
  if (missing.ifText && missing.thenText) {
    return "「もし（場面・条件）」と「まず（一手）」が、まだ空です。両方を書くと保存できます。";
  }
  return missing.ifText ? "「もし（場面・条件）」が、まだ空です。" : "「まず（一手）」が、まだ空です。";
};

export interface PocketSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly clinicOpenRequestCount?: number;
  /** 記録を変える。返す約束（Promise）は、端末への書き込みが終わってから結果を渡す */
  readonly onStateChange: RequestSave;
  readonly onOpenSupport: () => void;
  readonly onQuickRest?: () => void;
}

export function PocketSpace({
  state,
  toneCopy,
  clinicOpenRequestCount = 0,
  onStateChange,
  onOpenSupport,
  onQuickRest,
}: PocketSpaceProps) {
  const pocketHeadingId = useId();
  const resourceHeadingId = useId();
  const ifId = useId();
  const thenId = useId();
  const tagId = useId();
  const addErrorId = useId();
  const resKindId = useId();
  const resTitleId = useId();
  const resWhenId = useId();
  const resAltId = useId();

  const [ifText, setIfText] = useState("");
  const [thenText, setThenText] = useState("");
  const [settingTag, setSettingTag] = useState("");
  const [resKind, setResKind] = useState<PersonalResourceKind>("joy");
  const [resTitle, setResTitle] = useState("");
  const [resWhen, setResWhen] = useState("");
  const [resAlt, setResAlt] = useState("");
  const [resError, setResError] = useState("");
  const [feedback, setFeedback] = useState("");
  // 自分の If-Then を足す欄：空の欄の印と、保存の結果（押した場所のすぐ下に出す・B-10）
  const [addMissing, setAddMissing] = useState<MissingFields>(NO_MISSING);
  const [addNotice, setAddNotice] = useState<{ readonly message: string; readonly swap: ShelvedSwap | undefined }>({
    message: "",
    swap: undefined,
  });
  const ifInputRef = useRef<HTMLInputElement>(null);
  const thenInputRef = useRef<HTMLInputElement>(null);
  const addSubmitRef = useRef<HTMLButtonElement>(null);
  const pocketHeadingRef = useRef<HTMLHeadingElement>(null);

  // 1 タップコピー・静かな拡大表示・インライン編集・5 秒 Undo
  const [copiedId, setCopiedId] = useState<string | undefined>(undefined);
  const [readingItem, setReadingItem] = useState<IfThenPocketItem | undefined>(undefined);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [editIf, setEditIf] = useState("");
  const [editThen, setEditThen] = useState("");
  const [editTag, setEditTag] = useState("");
  const [editMissing, setEditMissing] = useState<MissingFields>(NO_MISSING);
  const editIfRef = useRef<HTMLInputElement>(null);
  const editThenRef = useRef<HTMLInputElement>(null);
  // 取り消しは、消した 1 件だけを元の位置へ戻す（ほかの変更は巻き戻さない・A-6）
  const [deletedItem, setDeletedItem] = useState<DeletedPocketItem | undefined>(undefined);
  const undoTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== undefined) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  // 「大きく読む」のあいだは、キーボードの位置を中だけで回し、閉じたら開いたボタンへ戻す。Esc でも閉じる（B-5）
  const readSheetRef = useRef<HTMLElement>(null);
  const readSheetFocus = useModalFocus({
    containerRef: readSheetRef,
    active: readingItem !== undefined,
    onClose: () => {
      setReadingItem(undefined);
    },
  });

  const pinnedItems = state.pocketItems.filter((item) => item.pinnedInPocket);

  const handleCopyText = (id: string, text: string): void => {
    // 「コピー済み」は、本当に写せたときだけ出す（B-9）
    void copyTextToClipboard(text).then((copied) => {
      if (!copied) {
        setCopiedId(undefined);
        setFeedback("コピーできませんでした。画面の文章をそのままお使いください。");
        return;
      }
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? undefined : cur));
      }, 2200);
    });
  };

  /** 記録を変え、端末への書き込みが終わってから結果を知らせる。書けなかったときは、保存していないことを知らせる。 */
  const commitThen = (next: PatientStateSnapshot, onSaved: () => void): void => {
    void onStateChange(next, FAILURE_SHOWN_NEAR_ACTION).then((outcome) => {
      if (outcome === "saved") {
        onSaved();
        return;
      }
      setFeedback(describeNotSaved(outcome));
    });
  };

  const handleRemoveWithUndo = (item: IfThenPocketItem): void => {
    const removed = removePocketItemWithUndo(state, item.id);
    commitThen(removed.next, () => {
      setDeletedItem(removed.deleted);
      setFeedback("ポケットから 1 文を消しました。");
      if (undoTimerRef.current !== undefined) {
        window.clearTimeout(undoTimerRef.current);
      }
      undoTimerRef.current = window.setTimeout(() => {
        setDeletedItem(undefined);
      }, 5500);
    });
  };

  return (
    <div className="patient-space">
      {feedback !== "" ? (
        <div
          className={`patient-status patient-status--notice pocket-toast${isNotSavedMessage(feedback) ? " patient-status--problem" : ""}`}
          role="status"
        >
          <span>{feedback}</span>
          {deletedItem !== undefined ? (
            <button
              type="button"
              className="patient-btn pocket-toast__undo"
              onClick={() => {
                setDeletedItem(undefined);
                commitThen(restorePocketItem(state, deletedItem), () => {
                  setFeedback("消した一文を元に戻しました。");
                });
              }}
            >
              元に戻す
            </button>
          ) : null}
        </div>
      ) : null}

      {readingItem !== undefined ? (
        <section
          ref={readSheetRef}
          className="clinic-show pocket-read-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="手元の一文（拡大表示）"
        >
          <div className="clinic-show__inner">
            <p className="clinic-show__eyebrow">いま手元に置く一文</p>
            <p className="clinic-show__note">もし：{readingItem.ifCondition}</p>
            <p className="clinic-show__line">{readingItem.thenAction}</p>
            <div className="clinic-show__actions">
              <button
                type="button"
                className="patient-btn patient-btn--primary"
                onClick={() => {
                  setReadingItem(undefined);
                }}
              >
                もとの画面へ戻る
              </button>
              {/* 全画面ではヘッダーが隠れるので、中にも支援先への 1 手を置く（B-5） */}
              <button
                type="button"
                className="patient-btn patient-btn--urgent-outline"
                onClick={() => {
                  readSheetFocus.release();
                  setReadingItem(undefined);
                  onOpenSupport();
                }}
              >
                <IconPhone />
                支援先
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <section className="patient-section" aria-labelledby={pocketHeadingId}>
        {/* 開いてすぐ一文に届くよう、見出しの説明は 1 行にし、「ひと呼吸おく」は見出しの横に置く（B-3） */}
        <div className="section-head pocket-head">
          <div className="pocket-head__row">
            <h2 id={pocketHeadingId} ref={pocketHeadingRef} tabIndex={-1}>
              If-Then ポケット
            </h2>
            {onQuickRest !== undefined ? (
              <button type="button" className="patient-btn pocket-head__rest" onClick={onQuickRest}>
                ひと呼吸おく
              </button>
            ) : null}
          </div>
          <p className="patient-note">
            {pinnedItems.length > 0
              ? `手元に ${String(RECOMMENDED_POCKET_PIN_LIMIT)} 件まで留められます（4 件目からは、古い順に棚へしまいます）。`
              : toneCopy.pocketIntro}
          </p>
        </div>

        {pinnedItems.length > 0 ? (
          <ul className="pocket-list">
            {pinnedItems.map((item) => {
              const isEditing = editingId === item.id;
              const isCopied = copiedId === item.id;
              return (
                <li key={item.id} className="pocket-item">
                  <div className="pocket-item__meta">
                    <span className="patient-chip">{item.origin === "own" ? "自分の言葉" : "アトリエの見本から"}</span>
                    {item.settingTag !== undefined ? <span className="patient-chip">{item.settingTag}</span> : null}
                  </div>
                  {isEditing ? (
                    <form
                      className="patient-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const missing = findMissing(editIf, editThen);
                        if (hasMissing(missing)) {
                          // 黙って何もしないのではなく、空の欄を示して、そこへ移る（B-10）
                          setEditMissing(missing);
                          (missing.ifText ? editIfRef : editThenRef).current?.focus();
                          return;
                        }
                        setEditMissing(NO_MISSING);
                        commitThen(
                          upsertPocketItem(state, {
                            id: item.id,
                            origin: item.origin,
                            ...(item.sourceModuleId === undefined ? {} : { sourceModuleId: item.sourceModuleId }),
                            ifCondition: editIf,
                            thenAction: editThen,
                            settingTag: editTag,
                            pinnedInPocket: item.pinnedInPocket,
                          }),
                          () => {
                            setFeedback("一文を更新しました。");
                          },
                        );
                        setEditingId(undefined);
                      }}
                    >
                      <div className="patient-field">
                        <label htmlFor={`edit-if-${item.id}`}>もし（場面・条件）</label>
                        <input
                          ref={editIfRef}
                          id={`edit-if-${item.id}`}
                          type="text"
                          value={editIf}
                          aria-invalid={editMissing.ifText ? true : undefined}
                          aria-describedby={editMissing.ifText ? `edit-error-${item.id}` : undefined}
                          onChange={(event) => {
                            setEditIf(event.target.value);
                            setEditMissing((prev) => ({ ...prev, ifText: false }));
                          }}
                        />
                      </div>
                      <div className="patient-field">
                        <label htmlFor={`edit-then-${item.id}`}>まず（一手）</label>
                        <input
                          ref={editThenRef}
                          id={`edit-then-${item.id}`}
                          type="text"
                          value={editThen}
                          aria-invalid={editMissing.thenText ? true : undefined}
                          aria-describedby={editMissing.thenText ? `edit-error-${item.id}` : undefined}
                          onChange={(event) => {
                            setEditThen(event.target.value);
                            setEditMissing((prev) => ({ ...prev, thenText: false }));
                          }}
                        />
                      </div>
                      <div className="patient-field">
                        <label htmlFor={`edit-tag-${item.id}`}>条件ラベル（任意）</label>
                        <input
                          id={`edit-tag-${item.id}`}
                          type="text"
                          value={editTag}
                          onChange={(event) => {
                            setEditTag(event.target.value);
                          }}
                        />
                      </div>
                      {hasMissing(editMissing) ? (
                        <p className="patient-error" id={`edit-error-${item.id}`} role="alert">
                          {describeMissing(editMissing)}
                        </p>
                      ) : null}
                      <div className="patient-btn-row">
                        <button type="submit" className="patient-btn patient-btn--primary">
                          この内容で更新する
                        </button>
                        <button
                          type="button"
                          className="patient-btn"
                          onClick={() => {
                            setEditingId(undefined);
                            setEditMissing(NO_MISSING);
                          }}
                        >
                          キャンセル
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="pocket-item__if">
                        <strong>もし：</strong>
                        {item.ifCondition}
                      </p>
                      <p className="pocket-item__then">
                        <strong>まず：</strong>
                        {item.thenAction}
                      </p>
                      <div className="patient-btn-row">
                        <button
                          type="button"
                          className="patient-btn"
                          onClick={() => {
                            handleCopyText(item.id, item.thenAction);
                          }}
                        >
                          {isCopied ? <IconCheck /> : <IconCopy />}
                          {isCopied ? "コピー済み" : "コピー"}
                        </button>
                        <button
                          type="button"
                          className="patient-btn"
                          onClick={() => {
                            setReadingItem(item);
                          }}
                        >
                          <IconExpand />
                          大きく読む
                        </button>
                        <button
                          type="button"
                          className="patient-btn"
                          onClick={() => {
                            setEditingId(item.id);
                            setEditMissing(NO_MISSING);
                            setEditIf(item.ifCondition);
                            setEditThen(item.thenAction);
                            setEditTag(item.settingTag ?? "");
                          }}
                        >
                          言葉を整える
                        </button>
                        <button
                          type="button"
                          className="patient-btn"
                          onClick={() => {
                            commitThen(togglePocketPin(state, item.id), () => {
                              setFeedback("「アトリエの棚」へしまいました（消えていません）。");
                            });
                          }}
                        >
                          棚へしまう
                        </button>
                        <button
                          type="button"
                          className="patient-btn"
                          onClick={() => {
                            handleRemoveWithUndo(item);
                          }}
                        >
                          消す
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="starter-box">
            {/* 「見本」はカードの枠の上に小さく載せ、行を増やさない（B-3：最初のボタンを近くに） */}
            <ul className="pocket-list pocket-list--starter" aria-label="見本（そのまま使えます）">
              {PATIENT_SCENARIOS.starterPocketLines.map((starter) => (
                <li key={starter.id} className="pocket-item pocket-item--starter">
                  <span className="pocket-item__legend" aria-hidden="true">
                    見本
                  </span>
                  <p className="pocket-item__if">
                    <strong>もし：</strong>
                    {starter.ifCondition}
                  </p>
                  <p className="pocket-item__then">
                    <strong>まず：</strong>
                    {starter.thenAction}
                  </p>
                  <div className="patient-btn-row">
                    <button
                      type="button"
                      className="patient-btn patient-btn--primary"
                      onClick={() => {
                        const result = savePocketItem(state, {
                          origin: "module_derived",
                          sourceModuleId: starter.sourceModuleId,
                          ifCondition: starter.ifCondition,
                          thenAction: starter.thenAction,
                          settingTag: starter.settingTag,
                          pinnedInPocket: true,
                        });
                        commitThen(result.next, () => {
                          setFeedback(describePocketSave(result, "ポケットへ残しました。"));
                        });
                        // 押したボタン（見本の一覧）は消えるので、ポケットの見出しへフォーカスを移す
                        pocketHeadingRef.current?.focus();
                      }}
                    >
                      ポケットへ残す
                    </button>
                    <button
                      type="button"
                      className="patient-btn"
                      onClick={() => {
                        handleCopyText(starter.id, starter.thenAction);
                      }}
                    >
                      {copiedId === starter.id ? <IconCheck /> : <IconCopy />}
                      {copiedId === starter.id ? "コピー済み" : "コピー"}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <details className="patient-details">
          <summary>自分の言葉で If-Then を 1 文追加する</summary>
          <form
            className="patient-form"
            onSubmit={(event) => {
              event.preventDefault();
              const missing = findMissing(ifText, thenText);
              if (hasMissing(missing)) {
                // 黙って何もしないのではなく、空の欄を示して、そこへ移る（B-10）
                setAddMissing(missing);
                setAddNotice({ message: "", swap: undefined });
                (missing.ifText ? ifInputRef : thenInputRef).current?.focus();
                return;
              }
              setAddMissing(NO_MISSING);
              const result = savePocketItem(state, {
                origin: "own",
                ifCondition: ifText,
                thenAction: thenText,
                settingTag,
                pinnedInPocket: true,
              });
              // 結果は書き終わってから出す。書けなかったときは、書いた文を欄に残したまま、そう伝える
              void onStateChange(result.next, FAILURE_SHOWN_NEAR_ACTION).then((outcome) => {
                if (outcome !== "saved") {
                  setAddNotice({ message: describeNotSaved(outcome), swap: undefined });
                  return;
                }
                setIfText("");
                setThenText("");
                setSettingTag("");
                setAddNotice({
                  message: describePocketSave(result, "自分の If-Then をポケットへ追加しました。"),
                  swap: shelvedSwapOf(result),
                });
              });
            }}
          >
            <div className="patient-field">
              <label htmlFor={ifId}>もし（場面・条件）</label>
              <input
                ref={ifInputRef}
                id={ifId}
                type="text"
                value={ifText}
                placeholder="例：職場で急に日付を聞かれたら"
                aria-invalid={addMissing.ifText ? true : undefined}
                aria-describedby={addMissing.ifText ? addErrorId : undefined}
                onChange={(event) => {
                  setIfText(event.target.value);
                  setAddMissing((prev) => ({ ...prev, ifText: false }));
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={thenId}>まず（一手）</label>
              <input
                ref={thenInputRef}
                id={thenId}
                type="text"
                value={thenText}
                placeholder="例：確認して、午後にお返事します。と伝える"
                aria-invalid={addMissing.thenText ? true : undefined}
                aria-describedby={addMissing.thenText ? addErrorId : undefined}
                onChange={(event) => {
                  setThenText(event.target.value);
                  setAddMissing((prev) => ({ ...prev, thenText: false }));
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={tagId}>条件ラベル（任意）</label>
              <input
                id={tagId}
                type="text"
                value={settingTag}
                placeholder="例：電話／声が出しにくいとき"
                onChange={(event) => {
                  setSettingTag(event.target.value);
                }}
              />
            </div>
            {hasMissing(addMissing) ? (
              <p className="patient-error" id={addErrorId} role="alert">
                {describeMissing(addMissing)}
              </p>
            ) : null}
            <button ref={addSubmitRef} type="submit" className="patient-btn patient-btn--primary">
              自分の If-Then を保存する
            </button>
            <SaveNotice
              message={addNotice.message}
              {...(addNotice.swap === undefined
                ? {}
                : {
                    actionLabel: "しまった一文を手元に戻す",
                    onAction: () => {
                      const swap = addNotice.swap;
                      if (swap === undefined) return;
                      // 押したボタンはすぐ消し（二度押さない）、結果の 1 行は書き終わってから出す
                      setAddNotice({ message: addNotice.message, swap: undefined });
                      void onStateChange(swapBackIntoPocket(state, swap.shelvedId, swap.newId), FAILURE_SHOWN_NEAR_ACTION).then((outcome) => {
                        setAddNotice({ message: outcome === "saved" ? SWAPPED_BACK_MESSAGE : describeNotSaved(outcome), swap: undefined });
                      });
                      // 押したボタンは消えるので、すぐ上の保存ボタンへフォーカスを移す
                      addSubmitRef.current?.focus();
                    },
                  })}
            />
          </form>
        </details>

        <p className="pocket-support-line">
          <span>つらさが強いときは、ひとりで抱えずに</span>
          <button type="button" className="patient-btn patient-btn--urgent-outline" onClick={onOpenSupport}>
            支援先（119・110）
          </button>
        </p>
      </section>

      <section className="patient-section" aria-labelledby={resourceHeadingId}>
        <div className="section-head">
          <h2 id={resourceHeadingId}>私を支えるもの</h2>
          <p className="patient-note">
            あなたがもともと持っている曲・場所・人・習慣の控えです。アトリエの教材とは別枠で扱い、医療者版・外部 AI・姉妹アプリへは一切送りません。
          </p>
        </div>

        {state.personalResources.length > 0 ? (
          <ul className="resource-list">
            {state.personalResources.map((res) => (
              <li key={res.id} className="resource-card">
                <div className="pocket-item__meta">
                  <span className="patient-chip patient-chip--personal">自分の工夫・端末内のみ</span>
                  <span className="patient-chip">{PERSONAL_RESOURCE_KIND_LABELS[res.kind]}</span>
                </div>
                <p className="resource-card__title">{res.title}</p>
                <p className="resource-card__meta">助かるとき：{res.whenUseful}</p>
                {res.fallbackAlternative !== undefined ? (
                  <p className="resource-card__meta">使いにくい日の代わり：{res.fallbackAlternative}</p>
                ) : null}
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    void onStateChange(removePersonalResource(state, res.id));
                  }}
                >
                  この支えを消す
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="patient-note">まだ登録はありません。好きな曲や落ち着くベンチなど、身近な支えを 1 つ残せます。</p>
        )}

        <form
          className="patient-form patient-form--compact-grid"
          onSubmit={(event) => {
            event.preventDefault();
            const added = addPersonalResource(state, {
              kind: resKind,
              title: resTitle,
              whenUseful: resWhen,
              fallbackAlternative: resAlt,
            });
            if (!added.ok) {
              setResError(added.error);
              return;
            }
            setResError("");
            // 「保存しました」は書き終わってから出す。書けなかったときは、書いた内容を欄に残したまま、この欄のすぐ上でそう伝える
            void onStateChange(added.value, FAILURE_SHOWN_NEAR_ACTION).then((outcome) => {
              if (outcome !== "saved") {
                setResError(describeNotSaved(outcome));
                return;
              }
              setResTitle("");
              setResWhen("");
              setResAlt("");
              setFeedback("「私を支えるもの」を端末内に保存しました（外部へは送りません）。");
            });
          }}
        >
          <div className="patient-field">
            <label htmlFor={resKindId}>種類</label>
            <select
              id={resKindId}
              value={resKind}
              onChange={(event) => {
                setResKind(event.target.value as PersonalResourceKind);
              }}
            >
              {PERSONAL_RESOURCE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {PERSONAL_RESOURCE_KIND_LABELS[kind]}
                </option>
              ))}
            </select>
          </div>
          <div className="patient-field">
            <label htmlFor={resTitleId}>支えの名前</label>
            <input
              id={resTitleId}
              type="text"
              value={resTitle}
              placeholder="例：好きな曲の一番だけ聴く／駅裏の静かなベンチ"
              onChange={(event) => {
                setResTitle(event.target.value);
              }}
            />
          </div>
          <div className="patient-field">
            <label htmlFor={resWhenId}>いつ・どんなときに助かるか</label>
            <input
              id={resWhenId}
              type="text"
              value={resWhen}
              placeholder="例：夕方に頭がいっぱいなとき"
              onChange={(event) => {
                setResWhen(event.target.value);
              }}
            />
          </div>
          <div className="patient-field">
            <label htmlFor={resAltId}>使いにくいときの代わり（任意）</label>
            <input
              id={resAltId}
              type="text"
              value={resAlt}
              placeholder="例：音がつらい日は窓の外を見る"
              onChange={(event) => {
                setResAlt(event.target.value);
              }}
            />
          </div>
          {resError !== "" ? (
            <p className="patient-error" role="alert">
              {resError}
            </p>
          ) : null}
          <div className="patient-form__submit">
            <button type="submit" className="patient-btn patient-btn--primary">
              支えを追加する
            </button>
          </div>
        </form>
      </section>

      <ClinicLineCard
        {...(state.clinicLine === undefined ? {} : { clinicLine: state.clinicLine })}
        openRequestCount={clinicOpenRequestCount}
        onSave={(text, note) =>
          // 書けなかったことは、カードのボタンのすぐ下で伝える（ここでは書けたときだけ知らせる）
          onStateChange(saveClinicLine(state, text, note), FAILURE_SHOWN_NEAR_ACTION).then((outcome) => {
            if (outcome === "saved") {
              setFeedback("「診察で見せる一行」を端末内に控えました。");
            }
            return outcome;
          })
        }
        onClear={() =>
          onStateChange(clearClinicLine(state), FAILURE_SHOWN_NEAR_ACTION).then((outcome) => {
            if (outcome === "saved") {
              setFeedback("「診察で見せる一行」を消しました。");
            }
            return outcome;
          })
        }
        onOpenSupport={onOpenSupport}
      />
    </div>
  );
}
