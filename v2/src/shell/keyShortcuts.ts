/**
 * 医療者版の「1 文字キーの近道（1〜5・F・[ ]）」の入／切を、表示の設定として端末に覚えておく（WCAG 2.1.4）。
 * - theme.ts と同じく外枠（shell）だけが保存領域に触れる。医療者版のコード（src/clinician/**）は入／切を受け取るだけ。
 * - 既定は「使う」。切ったときだけ "off" を残し、使うに戻したら消す。保存できない環境では、その場かぎりの設定になる。
 */

const KEY_SHORTCUTS_STORAGE_KEY = "atelier-v2-clinician-key-shortcuts";

export function readKeyShortcutsEnabled(): boolean {
  try {
    return window.localStorage.getItem(KEY_SHORTCUTS_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function storeKeyShortcutsEnabled(enabled: boolean): void {
  try {
    if (enabled) {
      window.localStorage.removeItem(KEY_SHORTCUTS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(KEY_SHORTCUTS_STORAGE_KEY, "off");
    }
  } catch {
    // 保存できない環境（プライベートブラウズなど）では、その場かぎりの設定にする
  }
}
