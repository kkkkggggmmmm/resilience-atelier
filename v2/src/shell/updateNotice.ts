/**
 * 「新しい版があります」の知らせを、アプリの外（Service Worker の登録）から画面へ渡す小さな置き場（A-7）。
 * 登録は画面の描画より後に終わることがあるので、先に届いた知らせも、あとから来た画面が受け取れるようにする。
 */
type UpdateListener = (applyUpdate: () => void) => void;

let pendingApply: (() => void) | undefined;
const listeners = new Set<UpdateListener>();

/** 新しい版が待っていることを知らせる（applyUpdate を呼ぶと切り替えて読み込み直す）。 */
export function announceUpdateReady(applyUpdate: () => void): void {
  pendingApply = applyUpdate;
  for (const listener of listeners) {
    listener(applyUpdate);
  }
}

/** 知らせを受け取る。すでに届いていれば、すぐに 1 回呼ぶ。戻り値で受け取りをやめる。 */
export function subscribeUpdateReady(listener: UpdateListener): () => void {
  listeners.add(listener);
  if (pendingApply !== undefined) {
    listener(pendingApply);
  }
  return () => {
    listeners.delete(listener);
  };
}
