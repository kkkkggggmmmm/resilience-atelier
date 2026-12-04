/**
 * 診察で見せる一行（spec/SPEC-patient-skill-studio.md 第 2 節・第 7.6 節）。
 * - 事前確認（編集・準備）→ 単一行の大きな表示モード →「見せ終わる」で戻る。
 * - 表示モードには削除ボタンを一切置かず、診察室で画面を渡す際の誤削除を構造的に防ぐ。
 */
import { useId, useState } from "react";
import { requestPrint } from "../../adapters/externalLinkAdapter.ts";
import type { ClinicOneLiner } from "../model/types.ts";

export interface ClinicLineCardProps {
  readonly clinicLine?: ClinicOneLiner;
  readonly onSave: (text: string, contextNote?: string) => void;
  readonly onClear: () => void;
}

export function ClinicLineCard({ clinicLine, onSave, onClear }: ClinicLineCardProps) {
  const headingId = useId();
  const inputId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState(clinicLine?.text ?? "");
  const [noteDraft, setNoteDraft] = useState(clinicLine?.contextNote ?? "");
  const [showing, setShowing] = useState(false);
  const [printStatus, setPrintStatus] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  const activeText = clinicLine?.text ?? "";

  if (showing && activeText !== "") {
    return (
      <section className="clinic-show" aria-label="診察で見せる一行（表示中）">
        <p className="clinic-show__eyebrow">診察で見せる一行</p>
        <p className="clinic-show__line">{activeText}</p>
        {clinicLine?.contextNote !== undefined ? <p className="clinic-show__note">メモ：{clinicLine.contextNote}</p> : null}
        <div className="clinic-show__actions">
          <button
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
      </section>
    );
  }

  return (
    <section className="patient-card" aria-labelledby={headingId}>
      <div className="patient-card__head">
        <h3 id={headingId}>診察で見せる一行</h3>
        <span className="patient-chip">端末内のみ保存</span>
      </div>
      <p className="patient-note">
        診察室で言葉に詰まりそうなときに、画面をそのまま見せるための一文です。「大きく見せる」画面には削除ボタンを置きません。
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
        <button type="submit" className="patient-btn">
          この一文を控える
        </button>
      </form>
    </section>
  );
}
