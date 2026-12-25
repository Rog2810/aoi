/*
 * Keeps Aoi working offline. Network first: always fresh when online; offline, pages opened before still open.
 * Each build registers this file with its own ?v= (see PwaRegister), and each build has its own cache, so installing
 * a new version clears the files of the old one.
 */
const PREFIX = "aoi-shell-";
const CACHE = PREFIX + (new URL(self.location.href).searchParams.get("v") || "unversioned");

self.addEventListener("install", (e) => {
  self.skipWaiting(); // take over straight away, instead of when every Aoi tab has been closed
  e.waitUntil(fill());
});

self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  ),
);

/** Saves the start page, plus every page the previous version had saved, so an update doesn't lose them offline. */
async function fill() {
  const cache = await caches.open(CACHE);
  await cache.addAll(["/", "/offline.html"].map((path) => new Request(path, { cache: "no-cache" })));
  const paths = await savedPaths();
  await Promise.allSettled(paths.map(async (path) => {
    const res = await fetch(path, { cache: "no-cache" });
    if (res.status === 200) await cache.put(path, res);
  }));
  // The scripts and styles those pages name.
  const files = new Set();
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (!res.headers.get("content-type")?.includes("text/html")) continue;
    for (const [file] of (await res.text()).matchAll(/\/_next\/static\/[^"'\\\s<>]+/g)) files.add(file);
  }
  await Promise.allSettled([...files].map((file) => cache.add(file)));
}

async function savedPaths() {
  const paths = new Set();
  for (const name of await caches.keys()) {
    if (!name.startsWith(PREFIX) || name === CACHE) continue;
    for (const { url } of await (await caches.open(name)).keys()) {
      const { origin, pathname } = new URL(url);
      if (origin === self.location.origin && !pathname.startsWith("/_next/")) paths.add(pathname);
    }
  }
  return [...paths];
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.status === 200) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
        }
        return res;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE);
        const hit = (await cache.match(req)) || (req.mode === "navigate" && (await cache.match("/offline.html")));
        return hit || Response.error();
      }),
  );
});
