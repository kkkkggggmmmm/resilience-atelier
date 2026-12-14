import type { PatientStateSnapshot } from "../model/types.ts";

/**
 * 端末へ書き込んだ結果。画面の「控えました ✓」「ポケットへ残しました。」などは、"saved"（書き終わった）のときだけ出す。
 * 書けなかったときは、押した場所のすぐ近くで、保存していないことを伝える（黙って「済んだ」と言わない）。
 * - storage_full：端末の保存容量がいっぱい
 * - write_failed：この環境では端末内へ書けない（保存の無効化・一部のプライベートブラウズなど）
 * - reloaded：書く前に、画面の記録を端末の最新へ入れ替えた（別のタブが先に更新した・開いた直後の読み込み・すべて消す）ので、いまの操作は書いていない
 */
export type SaveOutcome = "saved" | "storage_full" | "write_failed" | "reloaded";

export type NotSavedOutcome = Exclude<SaveOutcome, "saved">;

/** 書けなかったときの 1 行。ページ上の帯と、押した場所の近くの知らせで、同じ言い方を使う（同じ失敗を 2 か所には出さない）。 */
export const NOT_SAVED_MESSAGES: Readonly<Record<NotSavedOutcome, string>> = {
  storage_full: "端末の保存容量がいっぱいのため保存できませんでした。不要な記録を整理するか書き出してください。",
  write_failed: "この環境では端末内へ保存できませんでした。必要な一文は紙やメモへ控えてください。",
  reloaded: "記録を読み込み直したため、いまの操作は保存していません。もう一度お願いします。",
};

export const describeNotSaved = (outcome: NotSavedOutcome): string => NOT_SAVED_MESSAGES[outcome];

const NOT_SAVED_TEXTS: ReadonlySet<string> = new Set(Object.values(NOT_SAVED_MESSAGES));

/** 知らせの 1 行が「保存できませんでした」のどれかか。そうなら、済んだ知らせと同じ見た目にせず、失敗の見た目（緋の枠）で出す。 */
export const isNotSavedMessage = (text: string): boolean => NOT_SAVED_TEXTS.has(text);

/** 保存を頼むときの添え書き。 */
export interface SaveRequestOptions {
  /**
   * true：書けなかったことは、頼んだ側が押した場所のすぐ近くで伝える（describeNotSaved の 1 行）。
   * ページ上の帯（role="alert"）には同じ文を重ねない。目で見ても読み上げでも、1 回の失敗は 1 回だけ伝える。
   * 付けない操作（音・話し方の切り替えなど、近くに知らせの場所がないもの）は、ページ上の帯で伝える。
   */
  readonly failureShownNearAction?: boolean;
}

/** 押した場所の近くで「保存できませんでした」を伝える操作が付ける添え書き。 */
export const FAILURE_SHOWN_NEAR_ACTION: SaveRequestOptions = { failureShownNearAction: true };

/** 記録を端末へ書くよう頼む。返す約束（Promise）は、書き終わってから結果を渡す。 */
export type RequestSave = (next: PatientStateSnapshot, options?: SaveRequestOptions) => Promise<SaveOutcome>;
