/**
 * PWA オフライン Service Worker 登録とオンライン／オフライン検知アダプタ
 * （spec/SPEC-architecture-and-roadmap.md 第 2.1 節）。
 * - ブラウザの navigator.serviceWorker・navigator.onLine・online/offline イベントを adapters/ に隔離する。
 * - 非対応環境やネイティブ（Capacitor）環境でも例外を投げず静かに結果を返す。
 */

export interface ServiceWorkerContainerLike {
  readonly register: (scriptURL: string, options?: { readonly scope?: string }) => Promise<{ readonly scope?: string }>;
}

export interface RegisterSwOptions {
  /** 本番 Web ビルドでのみ true にする（dev や Capacitor ネイティブでは false）。 */
  readonly enabled: boolean;
  readonly scriptUrl?: string;
  readonly scope?: string;
  readonly serviceWorker?: ServiceWorkerContainerLike | undefined;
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
    return { status: "registered", scope: registration.scope ?? scope };
  } catch {
    return { status: "failed" };
  }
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
