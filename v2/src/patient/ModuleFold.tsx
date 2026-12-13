/**
 * 教材ページの「先に読むもの」のあとに置く、たたんだ枠（B-4）。
 *
 * - 閉じていても、何が入っているかが 1 行（と小さな補足）で分かるようにする。
 * - 中の部品は閉じても消さない（書きかけ・開いた場面などはそのまま残る）。
 * - 閉じたときに止めたいもの（音のガイドなど）は onClose で止める。見えないまま音が続かないようにするため。
 */
import type { ReactNode } from "react";

export interface ModuleFoldProps {
  /** 閉じていても見える 1 行（何が入っているか） */
  readonly title: string;
  /** 1 行の下に小さく添える補足（具体的な題など） */
  readonly hint?: string;
  /** 閉じたときに呼ぶ（音を止めるなど） */
  readonly onClose?: () => void;
  readonly children: ReactNode;
}

export function ModuleFold({ title, hint, onClose, children }: ModuleFoldProps) {
  return (
    <details
      className="module-fold"
      onToggle={(event) => {
        if (!event.currentTarget.open) {
          onClose?.();
        }
      }}
    >
      <summary className="module-fold__summary">
        <span className="module-fold__title">{title}</span>
        {hint !== undefined && hint !== "" ? <span className="module-fold__hint">{hint}</span> : null}
      </summary>
      <div className="module-fold__body">{children}</div>
    </details>
  );
}
