/**
 * まだ本物になっていない機能の枠の、いちばん最初に置く 1 行（B-2・Owner の判断 D2「試作と書いて残す」）。
 * 押しても本来の働きをしない機能を、動くもののように見せない。2 行目に、いまできることを平らな言葉で書く。
 */
import type { ReactNode } from "react";

export const PROTOTYPE_LINE = "試作です。まだ使えません。";

export interface PrototypeNoteProps {
  /** いまできること・できないこと（1〜2 文）。 */
  readonly children?: ReactNode;
}

export function PrototypeNote({ children }: PrototypeNoteProps) {
  return (
    <div className="prototype-note" role="note">
      <p className="prototype-note__line">{PROTOTYPE_LINE}</p>
      {children !== undefined ? <p className="prototype-note__detail">{children}</p> : null}
    </div>
  );
}
