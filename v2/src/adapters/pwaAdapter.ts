/**
 * PWA オフライン Service Worker 登録とオンライン／オフライン検知アダプタ
 * （spec/SPEC-architecture-and-roadmap.md 第 2.1 節）。
 * - ブラウザの navigator.serviceWorker・navigator.onLine・online/offline イベントを adapters/ に隔離する。
 * - 非対応環境やネイティブ（Capacitor）環境でも例外を投げず静かに結果を返す。
 * - 新しい版が届いて待っているときは onUpdateReady で知らせ、本人が「更新する」を選んだときだけ切り替えて読み込み直す（A-7）。
 */

/** 待っている新しい版へ送る「いま切り替えてよい」の合図。scripts/pwaPlugin.ts の同名の値と同じ文字列。 */
export const SKIP_WAITING_MESSAGE = "atelier-skip-waiting";

export interface ServiceWorkerLike {
  readonly state?: string;
  readonly postMessage?: (message: unknown) => void;
  readonly addEventListener?: (type: "statechange", listener: () => void) => void;
}

export interface ServiceWorkerRegistrationLike {
  readonly scope?: string;
  readonly waiting?: ServiceWorkerLike | null;
  readonly installing?: ServiceWorkerLike | null;
  readonly addEventListener?: (type: "updatefound", listener: () => void) => void;
}

export interface ServiceWorkerContainerLike {
  readonly register: (scriptURL: string, options?: { readonly scope?: string }) => Promise<ServiceWorkerRegistrationLike>;
  /** いまこのページを受け持っている版（初めて開いたときは null） */
  readonly controller?: unknown;
  readonly addEventListener?: (type: "controllerchange", listener: () => void) => void;
}

export interface RegisterSwOptions {
  /** 本番 Web ビルドでのみ true にする（dev や Capacitor ネイティブでは false）。 */
  readonly enabled: boolean;
  readonly scriptUrl?: string;
  readonly scope?: string;
  readonly serviceWorker?: ServiceWorkerContainerLike | undefined;
  /** 新しい版が待っているときに呼ぶ。渡す関数を呼ぶと、新しい版に切り替えて読み込み直す。 */
  readonly onUpdateReady?: (applyUpdate: () => void) => void;
  /** 切り替えたあとの読み込み直し（試験用に差し替えられる） */
  readonly reload?: () => void;
}

export type RegisterSwResult =
  | { readonly status: "registered"; readonly scope: string }
  | { readonly status: "skipped" }
  | { readonly status: "unsupported" }
  | { readonly status: "failed" };

function defaultServiceWorker(): ServiceWorkerContainerLike | undefined {
  const nav: unknown = Reflect.get(globalThis, "navigator");
  if (typeof nav !== "object" || nav === null) {
    return undefined;
  }
  const sw: unknown = Reflect.get(nav, "serviceWorker");
  if (typeof sw !== "object" || sw === null || typeof Reflect.get(sw, "register") !== "function") {
    return undefined;
  }
  return sw as ServiceWorkerContainerLike;
}

export async function registerOfflineServiceWorker(options: RegisterSwOptions): Promise<RegisterSwResult> {
  if (!options.enabled) {
    return { status: "skipped" };
  }
  const container = "serviceWorker" in options ? options.serviceWorker : defaultServiceWorker();
  if (container === undefined) {
    return { status: "unsupported" };
  }
  const scriptUrl = options.scriptUrl ?? "./sw.js";
  const scope = options.scope ?? "./";
  try {
    const registration = await container.register(scriptUrl, { scope });
    if (options.onUpdateReady !== undefined) {
      watchForWaitingUpdate(container, registration, options.onUpdateReady, options.reload ?? reloadCurrentPage);
    }
    return { status: "registered", scope: registration.scope ?? scope };
  } catch {
    return { status: "failed" };
  }
}

function reloadCurrentPage(): void {
  const loc: unknown = Reflect.get(globalThis, "location");
  if (typeof loc === "object" && loc !== null && typeof Reflect.get(loc, "reload") === "function") {
    (loc as Location).reload();
  }
}

function watchForWaitingUpdate(
  container: ServiceWorkerContainerLike,
  registration: ServiceWorkerRegistrationLike,
  onUpdateReady: (applyUpdate: () => void) => void,
  reload: () => void,
): void {
  let announced = false;
  const announce = (worker: ServiceWorkerLike): void => {
    // 初めて取り付けたとき（このページを受け持つ版がまだない）は、知らせずにそのまま使う
    if (announced || container.controller === null || container.controller === undefined) {
      return;
    }
    announced = true;
    onUpdateReady(() => {
      let reloaded = false;
      container.addEventListener?.("controllerchange", () => {
        if (reloaded) {
          return;
        }
        reloaded = true;
        reload();
      });
      worker.postMessage?.(SKIP_WAITING_MESSAGE);
    });
  };
  if (registration.waiting !== undefined && registration.waiting !== null) {
    announce(registration.waiting);
  }
  registration.addEventListener?.("updatefound", () => {
    const installing = registration.installing;
    if (installing === undefined || installing === null) {
      return;
    }
    installing.addEventListener?.("statechange", () => {
      if (installing.state === "installed") {
        announce(installing);
      }
    });
  });
}

export function isOffline(navigatorLike?: { readonly onLine?: boolean }): boolean {
  const nav: unknown = navigatorLike ?? Reflect.get(globalThis, "navigator");
  if (typeof nav !== "object" || nav === null) {
    return false;
  }
  return Reflect.get(nav, "onLine") === false;
}

export function watchOnlineStatus(onOfflineChange: (offline: boolean) => void): () => void {
  const target: unknown = Reflect.get(globalThis, "window");
  if (
    typeof target !== "object" ||
    target === null ||
    typeof Reflect.get(target, "addEventListener") !== "function" ||
    typeof Reflect.get(target, "removeEventListener") !== "function"
  ) {
    return () => undefined;
  }
  const win = target as Window;
  const handleOffline = (): void => {
    onOfflineChange(true);
  };
  const handleOnline = (): void => {
    onOfflineChange(false);
  };
  win.addEventListener("offline", handleOffline);
  win.addEventListener("online", handleOnline);
  return () => {
    win.removeEventListener("offline", handleOffline);
    win.removeEventListener("online", handleOnline);
  };
}
