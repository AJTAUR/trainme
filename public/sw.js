/* TrainMe service worker.
 * 1. Offline app shell: the Home Screen app reopens to /workout with no signal (pages network-first,
 *    falling back to the last good copy; build assets and icons cache-first).
 * 2. Timed-set alerts pushed while the app is closed or the phone is locked.
 *
 * classify() and shouldCache() mirror src/lib/swStrategy.ts; src/lib/swStrategy.test.ts runs the same
 * cases against both copies, so change them together.
 */
const CACHE_NAME = "trainme-shell-v1";
const CACHE_PREFIX = "trainme-";
const PRECACHE_PAGES = ["/workout", "/"];
/** On a weak signal, wait this long for the network before showing the cached page. */
const NAVIGATION_TIMEOUT_MS = 4000;

const NEVER_CACHED = ["/api", "/login", "/logout"];
const STATIC_PREFIXES = ["/_next/static/", "/icons/"];

function classify(request, origin) {
  if (request.method !== "GET") return "ignore";
  let url;
  try { url = new URL(request.url); } catch { return "ignore"; }
  if (url.origin !== origin) return "ignore";
  const path = url.pathname;
  if (NEVER_CACHED.some((p) => path === p || path.startsWith(`${p}/`))) return "ignore";
  if (STATIC_PREFIXES.some((p) => path.startsWith(p))) return "static";
  if (request.mode === "navigate") return "navigate";
  return "ignore";
}

function shouldCache(response, route) {
  if (route === "ignore") return false;
  if (!response.ok || response.redirected || response.type !== "basic") return false;
  if (route === "navigate") return (response.contentType ?? "").toLowerCase().includes("text/html");
  return true;
}

function responseInfo(res) {
  // Responses built in tests have type "default"; real same-origin fetches are "basic".
  const type = res.type === "default" ? "basic" : res.type;
  return { ok: res.ok, redirected: res.redirected, type, contentType: res.headers.get("content-type") };
}

/** Pages are cached by path only, so /workout?start=x falls back to the /workout copy. */
function pageKey(url) {
  const u = new URL(url, self.location.origin);
  return u.origin + u.pathname;
}

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(PRECACHE_PAGES.map(async (page) => {
    try {
      const res = await fetch(page, { credentials: "same-origin" });
      if (!shouldCache(responseInfo(res), "navigate")) return;
      const html = await res.clone().text();
      await cache.put(pageKey(page), res);
      const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s<>()\\]+/g) || [])];
      await Promise.all(assets.map((a) => cache.add(a).catch(() => undefined)));
    } catch { /* offline or logged out: pages are cached on the next visit instead */ }
  }));
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(precache().catch(() => undefined));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== CACHE_NAME).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (shouldCache(responseInfo(res), "static")) await cache.put(request, res.clone()).catch(() => undefined);
  return res;
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const key = pageKey(request.url);
  const network = fetch(request).then(async (res) => {
    if (shouldCache(responseInfo(res), "navigate")) await cache.put(key, res.clone()).catch(() => undefined);
    return res;
  });
  network.catch(() => undefined); // a late failure after the cached copy was shown is not an error
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(resolve, NAVIGATION_TIMEOUT_MS); });
  try {
    const first = await Promise.race([network, slow.then(() => null)]);
    if (first) return first;
    // Weak signal: show the saved copy if there is one, else keep waiting for the network.
    return (await cache.match(key)) || (await network);
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener("fetch", (event) => {
  const route = classify(event.request, self.location.origin);
  if (route === "static") event.respondWith(cacheFirst(event.request));
  else if (route === "navigate") event.respondWith(networkFirst(event.request));
  // "ignore": no respondWith, the browser goes to the network as usual.
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* non-JSON payload */ }
  const title = typeof data.title === "string" && data.title ? data.title : "TrainMe";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      tag: typeof data.tag === "string" ? data.tag : "trainme",
      icon: "/icons/icon-192.png",
      renotify: true,
      requireInteraction: false,
      data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/workout" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/workout";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const existing = list.find((c) => new URL(c.url).pathname === url) || list[0];
      if (existing) {
        return existing.focus().then((c) => (c && new URL(c.url).pathname !== url && "navigate" in c ? c.navigate(url) : c));
      }
      return self.clients.openWindow(url);
    }),
  );
});
