/**
 * 記録が消える・置き換わる前の確かめの枠（A-6）。
 * - 出たときに枠へ移るので、キーボードや読み上げソフトでも、確かめが出たことに気づける。
 * - 進めるボタン（消える側）とやめるボタンを並べ、何が消えるかを本文に書く。
 */
import { useEffect, useId, useRef, type ReactNode } from "react";

export interface ConfirmCardProps {
  readonly title: string;
  readonly children?: ReactNode;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly confirmDisabled?: boolean;
}

export function ConfirmCard({ title, children, confirmLabel, cancelLabel, onConfirm, onCancel, confirmDisabled = false }: ConfirmCardProps) {
  const titleId = useId();
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  return (
    <div ref={boxRef} className="confirm-card" role="group" aria-labelledby={titleId} tabIndex={-1}>
      <p id={titleId} className="confirm-card__title">
        {title}
      </p>
      {children}
      <div className="patient-btn-row">
        <button type="button" className="patient-btn patient-btn--danger" disabled={confirmDisabled} onClick={onConfirm}>
          {confirmLabel}
        </button>
        <button type="button" className="patient-btn" onClick={onCancel}>
          {cancelLabel}
        </button>
      </div>
    </div>
  );
}
