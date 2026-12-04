/**
 * 文字数を、人が見て 1 文字と感じる単位（書記素）で数える。
 * 絵文字や結合文字（例: 👨‍👩‍👧、が＝か＋゛）を 1 文字として数えるので、「8 文字以上」「60 文字以内」の表示と一致する。
 */
const segmenter: Intl.Segmenter | undefined =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ja", { granularity: "grapheme" }) : undefined;

export function countCharacters(text: string): number {
  if (segmenter === undefined) {
    return Array.from(text).length;
  }
  let count = 0;
  for (const segment of segmenter.segment(text)) {
    if (segment.segment !== "") {
      count += 1;
    }
  }
  return count;
}
