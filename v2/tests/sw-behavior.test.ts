// A-7: 生成した Service Worker を、偽のブラウザ環境（node:vm）で実際に動かして確かめる。
// - 新しい版は取り付けたあと待ち、ページからの合図があったときだけ切り替える。
// - ページの取得でサーバーがエラーを返したら、手元の控え（index.html）に切り替える。
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { buildServiceWorkerSource, SKIP_WAITING_MESSAGE } from "../scripts/pwaPlugin.ts";

type Listener = (event: unknown) => void;

function loadWorker(network: (request: { url: string }) => Promise<Response>) {
  const listeners = new Map<string, Listener>();
  const stored = new Map<string, Response>();
  const cache = {
    addAll: (urls: readonly string[]) => {
      for (const url of urls) {
        stored.set(url, new Response(`cached:${url}`, { status: 200 }));
      }
      return Promise.resolve();
    },
    match: (request: string | { url: string }) => {
      const key = typeof request === "string" ? request : new URL(request.url).pathname.replace(/^\//u, "./");
      return Promise.resolve(stored.get(key)?.clone());
    },
    put: (request: string, response: Response) => {
      stored.set(request, response);
      return Promise.resolve();
    },
  };
  const skipWaiting = vi.fn(() => Promise.resolve());
  const context = {
    self: {
      location: { origin: "https://atelier.test" },
      addEventListener: (type: string, listener: Listener) => {
        listeners.set(type, listener);
      },
      skipWaiting,
      clients: { claim: () => Promise.resolve() },
    },
    caches: {
      open: () => Promise.resolve(cache),
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(true),
    },
    fetch: network,
    Response,
    URL,
  };
  runInNewContext(buildServiceWorkerSource("atelier-v2-test", ["./", "./index.html"]), context);
  const dispatch = (type: string, event: unknown): void => {
    const listener = listeners.get(type);
    if (listener === undefined) {
      throw new Error(`no ${type} listener`);
    }
    listener(event);
  };
  return { dispatch, skipWaiting };
}

function navigate(dispatch: (type: string, event: unknown) => void): Promise<Response> {
  let answered: Promise<Response> | undefined;
  dispatch("fetch", {
    request: { method: "GET", url: "https://atelier.test/", mode: "navigate" },
    respondWith: (response: Promise<Response>) => {
      answered = response;
    },
  });
  if (answered === undefined) {
    throw new Error("the worker did not answer the navigation");
  }
  return answered;
}

describe("offline Service Worker behaviour (A-7)", () => {
  it("installs without taking over, and switches only when the page sends the signal", async () => {
    const { dispatch, skipWaiting } = loadWorker(() => Promise.reject(new Error("offline")));
    let installed: Promise<unknown> | undefined;
    dispatch("install", {
      waitUntil: (work: Promise<unknown>) => {
        installed = work;
      },
    });
    await installed;
    expect(skipWaiting).not.toHaveBeenCalled();

    dispatch("message", { data: "something-else" });
    expect(skipWaiting).not.toHaveBeenCalled();
    dispatch("message", { data: SKIP_WAITING_MESSAGE });
    expect(skipWaiting).toHaveBeenCalledTimes(1);
  });

  it("falls back to the kept index.html when the server answers a page request with an error", async () => {
    const { dispatch } = loadWorker(() => Promise.resolve(new Response("server is down", { status: 503 })));
    dispatch("install", { waitUntil: () => undefined });
    await Promise.resolve();
    const answer = await navigate(dispatch);
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe("cached:./index.html");
  });

  it("still opens the kept index.html when the network is gone", async () => {
    const { dispatch } = loadWorker(() => Promise.reject(new Error("offline")));
    dispatch("install", { waitUntil: () => undefined });
    await Promise.resolve();
    const answer = await navigate(dispatch);
    expect(await answer.text()).toBe("cached:./index.html");
  });
});
