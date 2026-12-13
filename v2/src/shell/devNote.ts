/**
 * 「開発用の確認」（教材データの件数や検査の結果）を、当事者の画面に出すかどうか。
 * 当事者には開発者向けの言葉を見せない（B-1）。開発する人は、アドレスに ?dev=1 を付けたときだけ見られる。
 * 例：https://…/?dev=1#pocket
 */
export function isDevNoteRequested(search: string = typeof window === "undefined" ? "" : window.location.search): boolean {
  return new URLSearchParams(search).get("dev") === "1";
}
