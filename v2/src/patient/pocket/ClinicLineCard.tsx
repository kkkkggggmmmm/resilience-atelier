/**
 * 診察で見せる一行（spec/SPEC-patient-skill-studio.md 第 2 節・第 7.6 節）。
 * - 事前確認（編集・準備）→ 全画面隔離の単一行表示モード →「見せ終わる」で戻る。
 * - 表示モードには削除ボタンを一切置かず、かつ全画面オーバーレイ＋印刷時隔離（body[data-clinic-sheet-open]）により、
 *   診察室で画面を渡した際や印刷時に、ほかの If-Then や「私を支えるもの」が視界・紙面に漏れない構造にする。
 * - IndexedDB 非同期読込完了時に下書き入力欄を自動同期する。
 */
import { useEffect, useId, useRef, useState } from "react";
import { requestPrint } from "../../adapters/externalLinkAdapter.ts";
import { IconExpand } from "../../shell/icons.tsx";
import type { ClinicOneLiner } from "../model/types.ts";

export interface ClinicLineCardProps {
  readonly clinicLine?: ClinicOneLiner;
  readonly openRequestCount?: number;
  readonly onSave: (text: string, contextNote?: string) => void;
  readonly onClear: () => void;
}

export function ClinicLineCard({ clinicLine, openRequestCount = 0, onSave, onClear }: ClinicLineCardProps) {
  const headingId = useId();
  const inputId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState(clinicLine?.text ?? "");
  const [noteDraft, setNoteDraft] = useState(clinicLine?.contextNote ?? "");
  const [showing, setShowing] = useState(false);
  const [printStatus, setPrintStatus] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [savedStamp, setSavedStamp] = useState(false);

  const lastHandledOpenRef = useRef(openRequestCount);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const activeText = clinicLine?.text ?? "";
  const activeTextRef = useRef(activeText);
  activeTextRef.current = activeText;

  // IndexedDB 非同期ハイドレーションや外部セット（TIER_3 等）とフォーム下書きを同期
  useEffect(() => {
    setDraft(clinicLine?.text ?? "");
    setNoteDraft(clinicLine?.contextNote ?? "");
  }, [clinicLine?.text, clinicLine?.contextNote, clinicLine?.updatedAt]);

  // 上部ショートカット「診察で見せる」の新規押下のみに応答（再マウントや編集保存で勝手に戻らない）
  useEffect(() => {
    if (openRequestCount > lastHandledOpenRef.current) {
      lastHandledOpenRef.current = openRequestCount;
      if (activeTextRef.current !== "") {
        setShowing(true);
      }
    }
  }, [openRequestCount]);

  // 表示モード中は body に隔離属性を付与（印刷隔離・背景スクロール抑止・フォーカス管理・Esc で戻る）
  useEffect(() => {
    if (!showing || activeText === "") {
      return undefined;
    }
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.dataset["clinicSheetOpen"] = "true";
    closeBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setShowing(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      delete document.body.dataset["clinicSheetOpen"];
      window.removeEventListener("keydown", onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [showing, activeText]);

  if (showing && activeText !== "") {
    return (
      <section
        className="clinic-show clinic-show--isolated clinic-show--exam-room"
        role="dialog"
        aria-modal="true"
        aria-label="診察で見せる一行（表示中）"
      >
        <div className="clinic-show__inner">
          <p className="clinic-show__eyebrow">診察で見せる一行（ほかの記録は表示されません）</p>
          <p className="clinic-show__line">{activeText}</p>
          {clinicLine?.contextNote !== undefined ? <p className="clinic-show__note">メモ：{clinicLine.contextNote}</p> : null}
          <div className="clinic-show__actions">
            <button
              ref={closeBtnRef}
              type="button"
              className="patient-btn patient-btn--primary"
              onClick={() => {
                setShowing(false);
              }}
            >
              見せ終わる
            </button>
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                const res = requestPrint();
                setPrintStatus(res === "requested" ? "" : "この環境では印刷できません。紙に書き写しておくと安心です。");
              }}
            >
              印刷する
            </button>
          </div>
          <p className="patient-status" role="status">
            {printStatus}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="patient-card clinic-card" aria-labelledby={headingId}>
      <div className="patient-card__head">
        <h3 id={headingId}>診察で見せる一行</h3>
        <span className="patient-chip">端末内のみ保存・全画面隔離表示</span>
      </div>
      <p className="patient-note">
        診察室で言葉に詰まりそうなときに、画面をそのまま見せるための一文です。「大きく見せる」画面ではほかの私的メモや削除ボタンをすべて隠します。
      </p>

      {activeText !== "" ? (
        <div className="clinic-preview">
          <p className="clinic-preview__text">{activeText}</p>
          {clinicLine?.contextNote !== undefined ? <p className="clinic-preview__note">{clinicLine.contextNote}</p> : null}
          <div className="patient-btn-row">
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              onClick={() => {
                setShowing(true);
              }}
            >
              <IconExpand />
              診察で大きく見せる
            </button>
            {confirmClear ? (
              <>
                <button
                  type="button"
                  className="patient-btn patient-btn--danger"
                  onClick={() => {
                    onClear();
                    setDraft("");
                    setNoteDraft("");
                    setConfirmClear(false);
                  }}
                >
                  本当にこの一行を消す
                </button>
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    setConfirmClear(false);
                  }}
                >
                  やめる
                </button>
              </>
            ) : (
              <button
                type="button"
                className="patient-btn"
                onClick={() => {
                  setConfirmClear(true);
                }}
              >
                一行を消す
              </button>
            )}
          </div>
        </div>
      ) : null}

      <form
        className="patient-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.trim() !== "") {
            onSave(draft, noteDraft);
            setConfirmClear(false);
            setSavedStamp(true);
            window.setTimeout(() => {
              setSavedStamp(false);
            }, 2500);
          }
        }}
      >
        <div className="patient-field">
          <label htmlFor={inputId}>診察で見せる一文</label>
          <input
            id={inputId}
            type="text"
            maxLength={140}
            value={draft}
            placeholder="例：薬の眠気がつらく、調整できるか相談したいです。"
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        </div>
        <div className="patient-field">
          <label htmlFor={noteId}>補足メモ（任意）</label>
          <input
            id={noteId}
            type="text"
            maxLength={100}
            value={noteDraft}
            placeholder="例：ここ 2 週間ほど午後の眠気が強い"
            onChange={(event) => {
              setNoteDraft(event.target.value);
            }}
          />
        </div>
        <div className="patient-btn-row">
          <button type="submit" className="patient-btn">
            {savedStamp ? "控えました ✓" : "この一文を控える"}
          </button>
        </div>
      </form>
    </section>
  );
}
