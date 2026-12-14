/**
 * 保存の結果を、押した場所のすぐ近くに 1 行で出す（B-10：押しても無反応・二重保存・黙った移動をなくす）。
 * - 読み上げを確実にするため、知らせの入れ物（role="status"）はいつも置いておき、中身だけを入れ替える。
 *   中身が空のあいだは場所を取らない（CSS の .save-notice:empty）。display:none にはしない
 *   （見えない入れ物に中身が入っても、読み上げられないことがあるため）。
 */
import { RECOMMENDED_POCKET_PIN_LIMIT } from "../model/types.ts";
import type { PocketSaveResult } from "../store/patientStore.ts";
import { isNotSavedMessage, type SaveOutcome } from "../store/saveOutcome.ts";

/** 画面が受け取る保存の結果（保存後の全体の状態は含めない）。 */
export type PocketSaveReport = Pick<PocketSaveResult, "outcome" | "saved" | "movedToShelf">;

/** 端末への書き込みが終わったあとの保存の結果。知らせは outcome が "saved" のときだけ「残しました」と言う。 */
export interface SettledPocketSave {
  readonly report: PocketSaveReport;
  readonly outcome: SaveOutcome;
}

/** 上限で棚へしまった一文を手元へ戻すための組。 */
export interface ShelvedSwap {
  readonly shelvedId: string;
  readonly newId: string;
}

/** 長い一文は、知らせの中では先頭だけを見せる。 */
export const shortenLine = (text: string, max = 18): string => {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max).join("")}…`;
};

/** 保存の結果を、平易な 1 行にする。added のときの言い方だけは、呼び出す場所ごとに変えられる。 */
export function describePocketSave(report: PocketSaveReport, addedMessage: string): string {
  if (report.outcome === "empty") {
    return "空の欄があるため、保存していません。";
  }
  if (report.outcome === "already_saved") {
    return report.saved?.pinnedInPocket === false
      ? "同じ一文が、もう棚にあります（二重には保存しません）。"
      : "同じ一文が、もうポケットにあります（二重には保存しません）。";
  }
  const base =
    report.outcome === "back_from_shelf"
      ? "棚にあった同じ一文を、ポケットへ戻しました。"
      : report.outcome === "updated"
        ? "一文を更新しました。"
        : addedMessage;
  const moved = report.movedToShelf[0];
  return moved === undefined
    ? base
    : `${base}手元は ${String(RECOMMENDED_POCKET_PIN_LIMIT)} 件までなので、いちばん古い一文「${shortenLine(moved.thenAction)}」を棚へしまいました（消えていません）。`;
}

/** 上限で棚へしまった一文があるときだけ、「戻す」ための組を返す。 */
export function shelvedSwapOf(report: PocketSaveReport): ShelvedSwap | undefined {
  const moved = report.movedToShelf[0];
  if (moved === undefined || report.saved === undefined) return undefined;
  return { shelvedId: moved.id, newId: report.saved.id };
}

/** 「戻す」を押したあとの 1 行。 */
export const SWAPPED_BACK_MESSAGE = "しまった一文を手元に戻しました。いま入れた一文は棚にあります（消えていません）。";

export interface SaveNoticeProps {
  /** 空文字のときは何も見せない */
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export function SaveNotice({ message, actionLabel, onAction }: SaveNoticeProps) {
  return (
    <div className={isNotSavedMessage(message) ? "save-notice save-notice--problem" : "save-notice"} role="status">
      {message !== "" ? (
        <>
          <span>{message}</span>
          {actionLabel !== undefined && onAction !== undefined ? (
            <button type="button" className="patient-btn save-notice__action" onClick={onAction}>
              {actionLabel}
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
