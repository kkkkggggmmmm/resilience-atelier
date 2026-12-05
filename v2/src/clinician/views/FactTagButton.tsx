/**
 * 医療者版で症例事実 ID（F01〜F14）をクリック／キーボードでその場照会できるインタラクティブタグ。
 * - 単なる飾り span ではなく、押すと該当する観察事実の区分と全文をポップオーバー表示する。
 * - onInspectFact が渡された場合は症例の事実照合ドロワーとも連動する。
 */
import { useState } from "react";
import { FACT_SECTION_LABELS, type CaseFact } from "../model/caseTypes.ts";

export interface FactTagButtonProps {
  readonly factId: string;
  readonly fact: CaseFact | undefined;
  readonly onInspectFact?: (factId: string) => void;
}

export function FactTagButton({ factId, fact, onInspectFact }: FactTagButtonProps) {
  const [open, setOpen] = useState(false);

  return (
    <span className="fact-tag-wrap">
      <button
        type="button"
        className={open ? "fact-tag fact-tag--interactive is-open" : "fact-tag fact-tag--interactive"}
        aria-expanded={open}
        title={fact?.text}
        onClick={() => {
          setOpen((prev) => !prev);
          onInspectFact?.(factId);
        }}
      >
        {factId}
      </button>
      {open && fact !== undefined ? (
        <span className="fact-popover" role="note">
          <strong>
            {fact.id}（{FACT_SECTION_LABELS[fact.section]}）
          </strong>
          ：{fact.text}
        </span>
      ) : null}
    </span>
  );
}
