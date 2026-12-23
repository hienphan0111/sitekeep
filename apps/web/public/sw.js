/*
 * SiteKeep service worker (#207 "Offline and mobile"; apps/web/src/offline/README in register.ts).
 *
 * What it keeps:
 *   - page navigations: network first; offline, the last copy of the app shell (index.html)
 *   - /assets/*: content-hashed files, cache first (a new release has new names)
 *   - icons, brand images, manifest: stale-while-revalidate
 *   - GET /api/v1/* JSON answers of the signed-in user: network first, the last answer only when
 *     offline (so pages opened before the connection dropped still open). Never kept: answers
 *     marked no-store, files and other non-JSON answers, sign-in routes, event streams.
 *   - /mcp, /wopi, /oauth2, /foundation, /documents, writes: not touched (writes go to the app's
 *     offline queue, src/offline/queue.ts)
 * The API answers belong to one user: the worker learns who is signed in from GET /api/v1/auth/me
 * (and from the app, message {type: "user"}); another user's answers are deleted first, and a signed-out
 * answer deletes them all. Sign-out, an ended session and offline
 * mode turned off delete every cache (message {type: "clear"}, and the app deletes them itself).
 */
const VERSION = "v2-nni";
const SHELL = `sitekeep-shell-${VERSION}`;
const ASSETS = `sitekeep-assets-${VERSION}`;
const API = `sitekeep-api-${VERSION}`;
/** The user the API answers belong to (stored in the API cache itself: a worker may be restarted). */
const USER_KEY = "/__sitekeep/user";
/** Answers larger than this are not kept. */
const MAX_API_BYTES = 2_000_000;
/** Old asset files beyond this count are dropped (releases replace them). */
const MAX_ASSETS = 400;

const STATIC_PATHS = /^\/(icons|brand)\/|^\/manifest\.webmanifest$/;

const mime = (res) => (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
const canKeep = (res) => res.status === 200 && !res.redirected && !/\b(no-store|private)\b/i.test(res.headers.get("cache-control") || "");

// A stale import could get index.html with status 200. Check even existing cache entries,
// so healthy offline files survive the worker upgrade but bad entries repair themselves.
function validAsset(path, res) {
  if (!canKeep(res)) return false;
  const type = mime(res);
  if (/\.m?js$/i.test(path)) return /^(?:application|text)\/(?:javascript|ecmascript)$/.test(type);
  if (/\.css$/i.test(path)) return type === "text/css";
  if (path === "/manifest.webmanifest") return type === "application/manifest+json" || type === "application/json";
  return /^(image|font)\//.test(type) || type === "application/wasm";
}

async function cachedAsset(cache, request, path) {
  const hit = await cache.match(request);
  if (hit && validAsset(path, hit)) return hit;
  if (hit) await cache.delete(request);
}

/** The shell and the scripts and styles it names. */
async function cacheShell() {
  const res = await fetch("/", { credentials: "same-origin", cache: "no-store" });
  if (!canKeep(res) || mime(res) !== "text/html") return;
  const html = await res.clone().text();
  const urls = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => new URL(m[1], self.location.origin));
  if (!urls.length || urls.some((url) => !url.pathname.startsWith("/assets/"))) return;
  const ready = await Promise.all(urls.map(async (url) => validAsset(url.pathname, await asset(new Request(url)))));
  if (!ready.every(Boolean)) return;
  const shell = await caches.open(SHELL);
  await shell.put("/", res);
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheShell().catch(() => undefined).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL, ASSETS, API]);
      for (const key of await caches.keys()) if (key.startsWith("sitekeep-") && !keep.has(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "clear") {
    event.waitUntil(
      (async () => {
        for (const key of await caches.keys()) if (key.startsWith("sitekeep-")) await caches.delete(key);
        if (event.ports && event.ports[0]) event.ports[0].postMessage({ ok: true });
      })(),
    );
  } else if (data.type === "user") {
    event.waitUntil(setUser(String(data.id || "")));
  } else if (data.type === "refresh-shell") {
    event.waitUntil(cacheShell().catch(() => undefined));
  }
});

async function cachedUser() {
  const res = await caches.match(USER_KEY, { cacheName: API });
  return res ? res.text() : null;
}

/** One user change at a time: two overlapping changes could delete answers kept in between. */
let userLock = Promise.resolve();

/** A different user than the cached answers belong to: those answers go first. */
function setUser(id) {
  userLock = userLock
    .then(async () => {
      if (!id) return void (await caches.delete(API));
      if ((await cachedUser()) === id) return;
      await caches.delete(API);
      const cache = await caches.open(API);
      await cache.put(USER_KEY, new Response(id, { headers: { "content-type": "text/plain" } }));
    })
    .catch(() => undefined);
  return userLock;
}

const API_SKIP = /^\/api\/v1\/(auth\/(?!me$)|notifications\/stream|.*\/(download|content|preview|thumbnail|raw|pdf)(\/|$))/;

/** GET /api/v1/auth/me tells whose answers are kept: another user's are deleted, none when signed out. */
async function noteSession(res) {
  try {
    const me = await res.clone().json();
    await setUser(me && typeof me.id === "string" ? me.id : "");
  } catch {
    /* not JSON: leave the cache as it is */
  }
}

async function api(request) {
  try {
    const res = await fetch(request);
    if (res.ok && new URL(request.url).pathname === "/api/v1/auth/me") await noteSession(res);
    const type = res.headers.get("content-type") || "";
    const cc = res.headers.get("cache-control") || "";
    const len = Number(res.headers.get("content-length") || 0);
    await userLock;
    if (res.ok && type.includes("application/json") && !/no-store/i.test(cc) && len <= MAX_API_BYTES && (await cachedUser())) {
      const copy = res.clone();
      caches.open(API).then((c) => c.put(request, copy)).catch(() => undefined);
    }
    return res;
  } catch (err) {
    const cached = (await cachedUser()) ? await caches.match(request, { cacheName: API }) : undefined;
    if (cached) {
      const headers = new Headers(cached.headers);
      headers.set("x-sitekeep-offline", "1");
      return new Response(await cached.blob(), { status: cached.status, headers });
    }
    throw err;
  }
}

async function trimAssets() {
  const cache = await caches.open(ASSETS);
  const keys = await cache.keys();
  for (const req of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(req);
}

async function navigation(request) {
  try {
    const res = await fetch(request);
    // A fresh shell for the next offline start (same HTML for every app path).
    if (canKeep(res) && mime(res) === "text/html") {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put("/", copy)).catch(() => undefined);
    }
    return res;
  } catch (err) {
    const cached = await caches.match("/", { cacheName: SHELL });
    if (cached && canKeep(cached) && mime(cached) === "text/html") return cached;
    throw err;
  }
}

async function asset(request, event) {
  const path = new URL(request.url).pathname;
  const cache = await caches.open(ASSETS);
  const cached = await cachedAsset(cache, request, path);
  if (cached) return cached;
  // An invalid response may still be fresh in the browser's separate HTTP cache.
  const res = await fetch(request, { cache: "reload" });
  if (validAsset(path, res)) {
    const write = cache.put(request, res.clone()).then(trimAssets);
    if (event) event.waitUntil(write.catch(() => undefined));
    else await write; // installation must complete its preloads before publishing the shell
  }
  return res;
}

async function staticFile(request, event) {
  const path = new URL(request.url).pathname;
  const cache = await caches.open(SHELL);
  const cached = await cachedAsset(cache, request, path);
  const fresh = fetch(request, { cache: "no-cache" })
    .then((res) => {
      if (validAsset(path, res)) event.waitUntil(cache.put(request, res.clone()).catch(() => undefined));
      return res;
    });
  if (cached) event.waitUntil(fresh.catch(() => undefined));
  return cached || fresh;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // Only the single-page app's own paths; server pages (OAuth, OpenCDE, shared links) go to the network.
    if (/^\/(api|mcp|wopi|oauth2|foundation|documents|s|assets)\//.test(url.pathname) || STATIC_PATHS.test(url.pathname)) return;
    event.respondWith(navigation(request));
  } else if (url.pathname.startsWith("/api/v1/")) {
    if (!API_SKIP.test(url.pathname) && !request.headers.has("range")) event.respondWith(api(request));
  } else if (url.pathname.startsWith("/assets/")) {
    if (!request.headers.has("range")) event.respondWith(asset(request, event));
  } else if (STATIC_PATHS.test(url.pathname)) {
    event.respondWith(staticFile(request, event));
  }
});
