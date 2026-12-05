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

/** 左向きの矢印（前の画面へ戻る） */
export function IconArrowLeft(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M19 12H6" />
      <path d="m11.5 6.5-5.5 5.5 5.5 5.5" />
    </Icon>
  );
}

/** 月（夜の表示：藍の闇） */
export function IconMoon(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />
    </Icon>
  );
}

/** 太陽（昼の表示：藍の紙） */
export function IconSun(props: IconProps) {
  return (
    <Icon {...props}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Icon>
  );
}

/** コピー */
export function IconCopy(props: IconProps) {
  return (
    <Icon {...props}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Icon>
  );
}

/** 音量あり */
export function IconVolume(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
    </Icon>
  );
}

/** 無音 */
export function IconVolumeOff(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      <path d="m21 9-6 6" />
      <path d="m15 9 6 6" />
    </Icon>
  );
}

/** 大きく表示 */
export function IconExpand(props: IconProps) {
  return (
    <Icon {...props}>
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </Icon>
  );
}
