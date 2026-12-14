/**
 * ゼロ依存のビルド時 PWA オフライン Service Worker 生成プラグイン（v2/scripts/pwaPlugin.ts）。
 * - vite build 完了時（closeBundle）に v2/dist/ 内の全静的成果物を走査し、内容ハッシュ付きキャッシュ名で sw.js を生成する。
 * - 対象は同一オリジンの GET のみ。POST（AI 中継）や /api/ や他オリジンは一切キャッシュしない。
 * - オフライン時も index.html・分割 JS/CSS チャンク・フォント・アイコンが返り、支援先（119/110）とポケットが開ける。
 * - 新しい版は、開いているタブの下で勝手に切り替えない。タブに「新しい版があります」と知らせ、
 *   本人が「更新する」を押したときだけ切り替える（古いタブが部品を取りに行けなくなるのを防ぐ・A-7）。
 * - ページの取得でサーバーがエラーを返したときは、手元の控え（index.html）に切り替える（A-7）。
 */

/** ページから届く「いま切り替えてよい」の合図。src/adapters/pwaAdapter.ts の SKIP_WAITING_MESSAGE と同じ文字列。 */
export const SKIP_WAITING_MESSAGE = "atelier-skip-waiting";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

function collectFiles(rootDir: string, currentDir = rootDir): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(rootDir, fullPath));
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, fullPath).split(path.sep).join("/");
      if (rel !== "sw.js" && !rel.endsWith(".map")) {
        results.push(rel);
      }
    }
  }
  return results.sort();
}

export function buildServiceWorkerSource(cacheName: string, precacheUrls: readonly string[]): string {
  const serializedList = JSON.stringify(precacheUrls, null, 2);
  return `// Auto-generated at build time by v2/scripts/pwaPlugin.ts — do not edit by hand.
const CACHE_NAME = ${JSON.stringify(cacheName)};
const CACHE_PREFIX = "atelier-v2-";
const PRECACHE_URLS = ${serializedList};
const SKIP_WAITING_MESSAGE = ${JSON.stringify(SKIP_WAITING_MESSAGE)};

// 新しい版は、取り付けたあと待つ。開いているタブが「更新する」と合図したときだけ切り替える。
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener("message", (event) => {
  if (event.data === SKIP_WAITING_MESSAGE) {
    void self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.split("/").some((segment) => segment === "api" || segment === "auth")) {
    return;
  }

  const isCacheableStaticResponse = (response) => {
    if (!response.ok || response.type !== "basic") {
      return false;
    }
    const cc = (response.headers.get("cache-control") ?? "").toLowerCase();
    if (cc.includes("no-store") || cc.includes("private")) {
      return false;
    }
    if (response.headers.has("set-cookie")) {
      return false;
    }
    return true;
  };

  const cachedIndex = () =>
    caches.open(CACHE_NAME).then((cache) => cache.match("./index.html", { ignoreVary: true }));

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isCacheableStaticResponse(response)) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy));
            return response;
          }
          // サーバーがエラーの画面を返したときは、手元の控えに切り替える（控えがなければ、そのまま返す）
          if (!response.ok) {
            return cachedIndex().then((cached) => cached ?? response);
          }
          return response;
        })
        .catch(() => cachedIndex().then((cached) => cached ?? Response.error())),
    );
    return;
  }

  event.respondWith(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.match(request, { ignoreVary: true }))
      .then((cached) => {
        if (cached !== undefined) {
          return cached;
        }
        return fetch(request).then((response) => {
          if (isCacheableStaticResponse(response)) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
  );
});
`;
}

export function pwaOfflinePlugin(): Plugin {
  let resolvedOutDir = "";
  let isBuild = false;

  return {
    name: "atelier-v2-pwa-offline",
    configResolved(config) {
      resolvedOutDir = config.build.outDir;
      isBuild = config.command === "build";
    },
    closeBundle() {
      if (!isBuild || resolvedOutDir === "") {
        return;
      }
      const files = collectFiles(resolvedOutDir);
      const hash = createHash("sha256");
      for (const rel of files) {
        hash.update(rel);
        hash.update(readFileSync(path.join(resolvedOutDir, rel)));
      }
      const cacheName = `atelier-v2-${hash.digest("hex").slice(0, 10)}`;
      const precacheUrls = ["./", ...files.map((rel) => `./${rel}`)];
      writeFileSync(path.join(resolvedOutDir, "sw.js"), buildServiceWorkerSource(cacheName, precacheUrls), "utf8");
    },
  };
}
