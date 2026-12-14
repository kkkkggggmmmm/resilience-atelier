/**
 * 全画面の表示（「大きく読む」「診察で見せる」）で、キーボードの位置（フォーカス）を中だけで回す（B-5）。
 *
 * - 開いたら、中の最初のボタン（または initialFocusRef）へ移す。
 * - Tab／Shift+Tab は中の部品だけを回り、後ろに隠れたページへ抜けない。Esc で閉じる。
 * - 閉じたら、開いたボタンへ戻す。開いたボタンが画面から消えていたら returnFocusRef へ戻す。
 * - release() は、閉じる前にフォーカスを開いたボタンへ戻す（中の「支援先」から移るとき、戻る場所を正しく覚えるため）。
 */
import { useCallback, useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function focusableIn(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter((element) => element.closest("[hidden]") === null);
}

function canTakeFocus(element: HTMLElement | null): element is HTMLElement {
  return element !== null && element.isConnected && element.closest("[hidden]") === null;
}

export interface ModalFocusOptions {
  readonly containerRef: RefObject<HTMLElement | null>;
  readonly active: boolean;
  readonly onClose: () => void;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}

export interface ModalFocusControls {
  /** フォーカスを、開いたボタンへ先に戻す（閉じる直前に使う） */
  readonly release: () => void;
}

export function useModalFocus({ containerRef, active, onClose, initialFocusRef, returnFocusRef }: ModalFocusOptions): ModalFocusControls {
  const onCloseRef = useRef(onClose);
  const openerRef = useRef<HTMLElement | null>(null);
  // release() のあとは、閉じるまで中へ引き戻さない
  const releasedRef = useRef(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const returnFocus = useCallback((): void => {
    releasedRef.current = true;
    const opener = openerRef.current;
    if (canTakeFocus(opener)) {
      opener.focus({ preventScroll: true });
      return;
    }
    const fallback = returnFocusRef?.current ?? null;
    if (canTakeFocus(fallback)) {
      fallback.focus({ preventScroll: true });
    }
  }, [returnFocusRef]);

  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const container = containerRef.current;
    if (container === null) {
      return undefined;
    }
    const current = document.activeElement;
    // 開いたボタンが表示中に消えた（カードが全画面に置きかわった）ときは、フォーカスは body にある。
    // body は戻り先にしない（returnFocusRef へ戻す）
    openerRef.current =
      current instanceof HTMLElement && current !== document.body && !container.contains(current) ? current : null;
    releasedRef.current = false;
    const first = initialFocusRef?.current ?? focusableIn(container)[0] ?? null;
    first?.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      if (releasedRef.current) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") {
        return;
      }
      const items = focusableIn(container);
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (firstItem === undefined || lastItem === undefined) {
        event.preventDefault();
        return;
      }
      const focused = document.activeElement;
      const inside = focused instanceof Node && container.contains(focused);
      if (event.shiftKey) {
        if (!inside || focused === firstItem) {
          event.preventDefault();
          lastItem.focus();
        }
      } else if (!inside || focused === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    // 何かの拍子にフォーカスが外へ出たら、中へ戻す
    const onFocusIn = (event: FocusEvent): void => {
      if (releasedRef.current) {
        return;
      }
      if (event.target instanceof Node && !container.contains(event.target)) {
        (focusableIn(container)[0] ?? container).focus();
      }
    };
    // キーは window で受ける（どこにフォーカスがあっても、最後に window まで届くため）
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
      returnFocus();
    };
  }, [active, containerRef, initialFocusRef, returnFocus]);

  return { release: returnFocus };
}
