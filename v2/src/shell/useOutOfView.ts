/**
 * 部品が画面からほぼ見えなくなったかどうか（B-6）。
 *
 * 背の低い画面や文字を大きくした画面では、ヘッダーを上に固定しない（本文を隠さないため・WCAG 2.2 の 2.4.11）。
 * そのため、下へ読み進めるとヘッダーの「支援先」が見えなくなる。そのときだけ右下に小さな「支援先」を出すために使う。
 * 見えているかを測れない環境（IntersectionObserver がない）では、いつも「見えている」と答える。
 */
import { useEffect, useState, type RefObject } from "react";

/** この割合より少なくしか見えていなければ「見えない」とする（端が少し切れただけでは出さない） */
const VISIBLE_RATIO = 0.6;

export function useOutOfView(targetRef: RefObject<HTMLElement | null>): boolean {
  const [outOfView, setOutOfView] = useState(false);

  useEffect(() => {
    const target = targetRef.current;
    if (target === null || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries[entries.length - 1];
        if (latest !== undefined) {
          setOutOfView(latest.intersectionRatio < VISIBLE_RATIO);
        }
      },
      { threshold: [0, VISIBLE_RATIO, 1] },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [targetRef]);

  return outOfView;
}
