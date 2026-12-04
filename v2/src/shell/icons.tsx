/**
 * 画面で使う小さな図記号。線の太さ（1.75）と角の丸みをそろえた自作の SVG で、外部のアイコン集は使わない。
 * 意味は必ず言葉でも書くので、図記号そのものは読み上げない（aria-hidden）。
 */
import type { ReactNode } from "react";

interface IconProps {
  readonly className?: string;
}

function Icon({ className, children }: IconProps & { readonly children: ReactNode }) {
  return (
    <svg
      className={className === undefined ? "icon" : `icon ${className}`}
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** 受話器（電話をかける） */
export function IconPhone(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M8.2 3.5 6 3.6C4.6 3.7 3.5 4.9 3.6 6.3c.6 7.6 6.5 13.5 14.1 14.1 1.4.1 2.6-1 2.7-2.4l.1-2.2a1 1 0 0 0-.7-1l-3.2-1a1 1 0 0 0-1 .3l-1.5 1.6a12.5 12.5 0 0 1-5.6-5.6l1.6-1.5a1 1 0 0 0 .3-1l-1-3.2a1 1 0 0 0-1-.7z" />
    </Icon>
  );
}

/** 外へ出る矢印（別のサイトを開く） */
export function IconExternal(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M14 4h6v6" />
      <path d="m20 4-8.5 8.5" />
      <path d="M18 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5.5" />
    </Icon>
  );
}

/** 丸に i（お知らせ） */
export function IconInfo(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5" />
      <path d="M12 7.6v.1" />
    </Icon>
  );
}

/** 若葉（アトリエの棚の印） */
export function IconLeaf(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M5 19C5 10.7 10.2 5 19 5c0 8.8-5.6 14-14 14z" />
      <path d="m5 19 8-8" />
    </Icon>
  );
}

/** 確認の印 */
export function IconCheck(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Icon>
  );
}

/** 下向きの矢印（このページの下の欄へ移る） */
export function IconArrowDown(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M12 5v13" />
      <path d="m6.5 12.5 5.5 5.5 5.5-5.5" />
    </Icon>
  );
}
