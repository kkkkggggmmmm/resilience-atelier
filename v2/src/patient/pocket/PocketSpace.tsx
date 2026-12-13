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
import { IconCheck, IconCopy, IconExpand } from "../../shell/icons.tsx";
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
  togglePocketPin,
  upsertPocketItem,
  type DeletedPocketItem,
} from "../store/patientStore.ts";
import { ClinicLineCard } from "./ClinicLineCard.tsx";

export interface PocketSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly clinicOpenRequestCount?: number;
  readonly onStateChange: (next: PatientStateSnapshot) => void;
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

  // 1 タップコピー・静かな拡大表示・インライン編集・5 秒 Undo
  const [copiedId, setCopiedId] = useState<string | undefined>(undefined);
  const [readingItem, setReadingItem] = useState<IfThenPocketItem | undefined>(undefined);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [editIf, setEditIf] = useState("");
  const [editThen, setEditThen] = useState("");
  const [editTag, setEditTag] = useState("");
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

  useEffect(() => {
    if (readingItem === undefined) {
      return undefined;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setReadingItem(undefined);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [readingItem]);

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

  const handleRemoveWithUndo = (item: IfThenPocketItem): void => {
    const removed = removePocketItemWithUndo(state, item.id);
    onStateChange(removed.next);
    setDeletedItem(removed.deleted);
    setFeedback("ポケットから 1 文を消しました。");
    if (undoTimerRef.current !== undefined) {
      window.clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = window.setTimeout(() => {
      setDeletedItem(undefined);
    }, 5500);
  };

  return (
    <div className="patient-space">
      <div className="pocket-quick-strip">
        {onQuickRest !== undefined ? (
          <button type="button" className="patient-btn" onClick={onQuickRest}>
            ひと呼吸おく
          </button>
        ) : null}
        <button type="button" className="patient-btn patient-btn--urgent-outline" onClick={onOpenSupport}>
          支援先（119・110）
        </button>
      </div>

      {feedback !== "" ? (
        <div className="patient-status patient-status--notice pocket-toast" role="status">
          <span>{feedback}</span>
          {deletedItem !== undefined ? (
            <button
              type="button"
              className="patient-btn pocket-toast__undo"
              onClick={() => {
                onStateChange(restorePocketItem(state, deletedItem));
                setDeletedItem(undefined);
                setFeedback("消した一文を元に戻しました。");
              }}
            >
              元に戻す
            </button>
          ) : null}
        </div>
      ) : null}

      {readingItem !== undefined ? (
        <section className="clinic-show pocket-read-sheet" role="dialog" aria-modal="true" aria-label="手元の一文（拡大表示）">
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
            </div>
          </div>
        </section>
      ) : null}

      <section className="patient-section" aria-labelledby={pocketHeadingId}>
        <div className="section-head">
          <h2 id={pocketHeadingId}>If-Then ポケット（手元の 1〜{RECOMMENDED_POCKET_PIN_LIMIT} 文）</h2>
          <p className="patient-note">
            {pinnedItems.length > 0
              ? `手元に ${String(RECOMMENDED_POCKET_PIN_LIMIT)} 件まで留められます（超えた分は棚へ移動）。`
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
                        if (editIf.trim() === "" || editThen.trim() === "") {
                          return;
                        }
                        onStateChange(
                          upsertPocketItem(state, {
                            id: item.id,
                            origin: item.origin,
                            ...(item.sourceModuleId === undefined ? {} : { sourceModuleId: item.sourceModuleId }),
                            ifCondition: editIf,
                            thenAction: editThen,
                            settingTag: editTag,
                            pinnedInPocket: item.pinnedInPocket,
                          }),
                        );
                        setEditingId(undefined);
                        setFeedback("一文を更新しました。");
                      }}
                    >
                      <div className="patient-field">
                        <label htmlFor={`edit-if-${item.id}`}>もし（場面・条件）</label>
                        <input
                          id={`edit-if-${item.id}`}
                          type="text"
                          value={editIf}
                          onChange={(event) => {
                            setEditIf(event.target.value);
                          }}
                        />
                      </div>
                      <div className="patient-field">
                        <label htmlFor={`edit-then-${item.id}`}>まず（一手）</label>
                        <input
                          id={`edit-then-${item.id}`}
                          type="text"
                          value={editThen}
                          onChange={(event) => {
                            setEditThen(event.target.value);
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
                      <div className="patient-btn-row">
                        <button type="submit" className="patient-btn patient-btn--primary">
                          この内容で更新する
                        </button>
                        <button
                          type="button"
                          className="patient-btn"
                          onClick={() => {
                            setEditingId(undefined);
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
                            onStateChange(togglePocketPin(state, item.id));
                            setFeedback("「アトリエの棚」へしまいました（消えていません）。");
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
            <ul className="pocket-list">
              {PATIENT_SCENARIOS.starterPocketLines.map((starter) => (
                <li key={starter.id} className="pocket-item pocket-item--starter">
                  <div className="pocket-item__meta">
                    <span className="patient-chip">見本（即用）</span>
                    <span className="patient-chip">{starter.settingTag}</span>
                  </div>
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
                        onStateChange(
                          upsertPocketItem(state, {
                            origin: "module_derived",
                            sourceModuleId: starter.sourceModuleId,
                            ifCondition: starter.ifCondition,
                            thenAction: starter.thenAction,
                            settingTag: starter.settingTag,
                            pinnedInPocket: true,
                          }),
                        );
                        setFeedback("ポケットへ残しました。");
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
              if (ifText.trim() === "" || thenText.trim() === "") {
                return;
              }
              onStateChange(
                upsertPocketItem(state, {
                  origin: "own",
                  ifCondition: ifText,
                  thenAction: thenText,
                  settingTag,
                  pinnedInPocket: true,
                }),
              );
              setIfText("");
              setThenText("");
              setSettingTag("");
              setFeedback("自分の If-Then をポケットへ追加しました。");
            }}
          >
            <div className="patient-field">
              <label htmlFor={ifId}>もし（場面・条件）</label>
              <input
                id={ifId}
                type="text"
                value={ifText}
                placeholder="例：職場で急に日付を聞かれたら"
                onChange={(event) => {
                  setIfText(event.target.value);
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={thenId}>まず（一手）</label>
              <input
                id={thenId}
                type="text"
                value={thenText}
                placeholder="例：確認して、午後にお返事します。と伝える"
                onChange={(event) => {
                  setThenText(event.target.value);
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
            <button type="submit" className="patient-btn patient-btn--primary">
              自分の If-Then を保存する
            </button>
          </form>
        </details>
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
                    onStateChange(removePersonalResource(state, res.id));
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
            setResTitle("");
            setResWhen("");
            setResAlt("");
            onStateChange(added.value);
            setFeedback("「私を支えるもの」を端末内に保存しました（外部へは送りません）。");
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
        onSave={(text, note) => {
          onStateChange(saveClinicLine(state, text, note));
          setFeedback("「診察で見せる一行」を端末内に控えました。");
        }}
        onClear={() => {
          onStateChange(clearClinicLine(state));
          setFeedback("「診察で見せる一行」を消しました。");
        }}
      />
    </div>
  );
}
