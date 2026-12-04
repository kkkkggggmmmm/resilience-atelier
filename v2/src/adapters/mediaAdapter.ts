/**
 * 動き・音・動画の扱い（spec/SPEC-patient-skill-studio.md 第 3 節）。
 * - 「動きを減らす」設定（prefers-reduced-motion）を検知し、仕組みアニメの代わりに静止したステップ図を出す。
 *   設定が分からない環境では、動きを減らす側に倒す。
 * - 再生はいつも本人の操作から。自動再生はせず、音は本人がオンにするまで消しておく（デフォルト無音）。
 *   動画は字幕を最初から表示する。
 */

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

type MotionListener = (event: { readonly matches: boolean }) => void;

/** window.matchMedia の結果のうち、ここで使う部分。 */
export interface MotionQueryList {
  readonly matches: boolean;
  readonly addEventListener?: (type: "change", listener: MotionListener) => void;
  readonly removeEventListener?: (type: "change", listener: MotionListener) => void;
}

export type MatchMedia = (query: string) => MotionQueryList;

function browserMatchMedia(): MatchMedia | undefined {
  const candidate: unknown = Reflect.get(globalThis, "matchMedia");
  if (typeof candidate !== "function") {
    return undefined;
  }
  const match = candidate as (this: unknown, query: string) => MotionQueryList;
  return (query) => match.call(globalThis, query);
}

const resolveMatchMedia = (matchMedia: MatchMedia | null | undefined): MatchMedia | undefined =>
  matchMedia === null ? undefined : (matchMedia ?? browserMatchMedia());

/** 「動きを減らす」設定が有効か。分からないときは true（穏やかな側）。 */
export function detectReducedMotion(matchMedia?: MatchMedia | null): boolean {
  const match = resolveMatchMedia(matchMedia);
  if (match === undefined) {
    return true;
  }
  try {
    return match(REDUCED_MOTION_QUERY).matches;
  } catch {
    return true;
  }
}

/** 設定の変化を知らせる。戻り値の関数を呼ぶと、知らせるのをやめる。 */
export function watchReducedMotion(onChange: (reduced: boolean) => void, matchMedia?: MatchMedia | null): () => void {
  const match = resolveMatchMedia(matchMedia);
  if (match === undefined) {
    return () => undefined;
  }
  const list = match(REDUCED_MOTION_QUERY);
  if (list.addEventListener === undefined || list.removeEventListener === undefined) {
    return () => undefined;
  }
  const listener: MotionListener = (event) => {
    onChange(event.matches);
  };
  list.addEventListener("change", listener);
  return () => {
    list.removeEventListener?.("change", listener);
  };
}

export type MediaKind = "video" | "audio" | "animation";

export interface PlaybackOptions {
  readonly reducedMotion: boolean;
  /** 本人が音をオンにしたときだけ true。省略時は無音。 */
  readonly soundEnabled?: boolean;
}

export interface PlaybackPlan {
  /** 自動再生はしない（再生は本人の操作から） */
  readonly autoplay: false;
  readonly muted: boolean;
  readonly loop: false;
  /** アニメの代わりに静止したステップ図を出す */
  readonly showStill: boolean;
  /** 字幕を最初から表示する */
  readonly captions: boolean;
}

export function planPlayback(kind: MediaKind, options: PlaybackOptions): PlaybackPlan {
  return {
    autoplay: false,
    muted: options.soundEnabled !== true,
    loop: false,
    showStill: kind === "animation" && options.reducedMotion,
    captions: kind === "video",
  };
}

/** <video>・<audio> 要素のうち、ここで設定する部分。 */
export interface PlayableElement {
  autoplay: boolean;
  muted: boolean;
  defaultMuted: boolean;
  loop: boolean;
}

export function applyPlaybackPlan(element: PlayableElement, plan: PlaybackPlan): void {
  element.autoplay = plan.autoplay;
  element.defaultMuted = plan.muted;
  element.muted = plan.muted;
  element.loop = plan.loop;
}
