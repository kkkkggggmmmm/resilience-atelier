/**
 * 文字をクリップボードへ写す小さな道具。
 * 書き込めたときだけ true を返す（拒否・非対応・例外はすべて false）。
 * 画面に「コピー済み」と出すのは true のときだけにする（失敗しても「コピー済み」と出さない）。
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard === undefined) {
      return false;
    }
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
