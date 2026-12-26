// This worker is registered by the installed app only. Cache the public shell,
// never a navigation URL, contact, API response, BotID request or uploaded photo.
const CACHE = "wavecard-shell-v1";
const ASSET =
  /^\/_next\/static\/(?:chunks|css|media)\/[\w./-]+\.(?:js|css|woff2?)(?:\?dpl=[\w-]+)?$/;

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function prepare() {
  const cache = await caches.open(CACHE);
  const previous = await cache.match("/");
  try {
    const response = await fetch("/", {
      credentials: "omit",
      redirect: "error",
      cache: "no-cache",
    });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html"))
      return !!previous;
    const html = await response.clone().text();
    if (!html.includes('name="application-name" content="Wavecard"')) return !!previous;
    const assets = new Set();
    for (const [, path] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (ASSET.test(path)) assets.add(path);
    }
    if (![...assets].some((path) => path.startsWith("/_next/static/chunks/app/page-")))
      return !!previous;

    // Install all the hashed bundles first so a failed refresh leaves the last working page intact.
    const present = await cache.keys();
    const missing = [...assets].filter(
      (path) => !present.some((item) => item.url === self.location.origin + path),
    );
    await cache.addAll(
      missing.map((path) => new Request(path, { credentials: "omit", redirect: "error" })),
    );
    await cache.put("/", response);
    for (const item of present) {
      const { pathname, search } = new URL(item.url);
      if (pathname !== "/" && !assets.has(pathname + search)) await cache.delete(item);
    }
    return true;
  } catch {
    return !!previous;
  }
}

let pending;
self.addEventListener("message", (event) => {
  if (event.data !== "wavecard:prepare") return;
  pending ??= prepare().finally(() => {
    pending = undefined;
  });
  event.waitUntil(
    pending.then((ready) => {
      if (ready) event.source?.postMessage("wavecard:ready");
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname + url.search;
  const home = request.mode === "navigate" && path === "/";
  if (!home && !ASSET.test(path)) return;

  event.respondWith(
    fetch(request).catch(async () => {
      const response = await (await caches.open(CACHE)).match(path);
      return response || Response.error();
    }),
  );
});
