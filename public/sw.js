/* TrainMe service worker.
 * 1. Offline app shell: the Home Screen app reopens to /workout with no signal (pages network-first,
 *    falling back to the last good copy; build assets and icons cache-first).
 *    The shell (/ and /workout) is saved on install AND re-warmed after the first good page load
 *    (and on a {type: "warm"} message from the page), because install usually happens on /login,
 *    signed out, when those pages only answer a redirect.
 * 2. Timed-set alerts pushed while the app is closed or the phone is locked.
 *
 * classify(), shouldCache(), missingPrecachePages(), messageType(), PRECACHE_PAGES and OFFLINE_TEXT
 * mirror src/lib/swStrategy.ts; src/lib/swStrategy.test.ts runs the same cases against both copies,
 * so change them together.
 */
const CACHE_NAME = "trainme-shell-v2";
const CACHE_PREFIX = "trainme-";
const PRECACHE_PAGES = ["/workout", "/"];
/** On a weak signal, wait this long for the network before showing the cached page. */
const NAVIGATION_TIMEOUT_MS = 4000;
const OFFLINE_TEXT =
  "Can't reach TrainMe (no signal, or the server is down). Your workout is saved on this phone. Your workout screen works offline; other screens need signal.";

const NEVER_CACHED = ["/api", "/login", "/logout", "/setup"];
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

function missingPrecachePages(cachedUrls, pages) {
  const have = new Set();
  for (const u of cachedUrls) {
    try { have.add(new URL(u).pathname); } catch { /* not a URL: ignore */ }
  }
  return pages.filter((p) => !have.has(p));
}

function messageType(data) {
  if (!data || typeof data !== "object") return null;
  const type = data.type;
  return type === "warm" || type === "clear" ? type : null;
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

/** Bumped by a "clear" (log out) so a warm-up already in flight does not put pages back. */
let generation = 0;

/**
 * Fetches one page and, if it is a good signed-in HTML answer, saves the build assets it uses and
 * then the page. All or nothing: if any asset fails (signal dropped, worker cut off) the page is not
 * saved, so it is not counted as warmed and the next good navigation or "warm" message retries.
 */
async function cachePage(cache, page) {
  const gen = generation;
  const res = await fetch(page, { credentials: "same-origin" });
  if (!shouldCache(responseInfo(res), "navigate")) return false; // redirected to /login, error, not HTML
  const html = await res.clone().text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s<>()\\]+/g) || [])];
  try {
    await Promise.all(assets.map(async (a) => { if (!(await cache.match(a))) await cache.add(a); }));
  } catch {
    return false;
  }
  if (gen !== generation) return false;
  const key = pageKey(page);
  await cache.put(key, res);
  if (gen !== generation) { // logged out while it was being stored
    await cache.delete(key).catch(() => undefined);
    return false;
  }
  return true;
}

async function precache() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(PRECACHE_PAGES.map((page) =>
    // offline or logged out: warmMissingPages() saves them after the first good page load instead
    cachePage(cache, page).catch(() => false)));
}

/** Pages saved by a warm-up in this worker's lifetime: each is warmed at most once (until a clear). */
const warmed = new Set();
let warming = null;

/** Saves any shell page that is not cached yet. Never throws, never runs twice at once. */
function warmMissingPages() {
  if (warming) return warming;
  warming = (async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.keys()).map((r) => r.url);
    const todo = missingPrecachePages(cached, PRECACHE_PAGES).filter((p) => !warmed.has(p));
    await Promise.all(todo.map(async (page) => {
      if (await cachePage(cache, page).catch(() => false)) warmed.add(page);
    }));
  })().catch(() => undefined).finally(() => { warming = null; });
  return warming;
}

/** Log out: forget every saved page (they show signed-in data); build assets and icons stay. */
async function clearPages() {
  generation += 1;
  warmed.clear();
  const names = (await caches.keys()).filter((n) => n.startsWith(CACHE_PREFIX));
  await Promise.all(names.map(async (name) => {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    await Promise.all(keys
      .filter((r) => !STATIC_PREFIXES.some((p) => new URL(r.url).pathname.startsWith(p)))
      .map((r) => cache.delete(r)));
  }));
}

/** No network and no saved copy: a tiny self-contained page instead of the browser's error. */
function offlineResponse() {
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light"><meta name="theme-color" content="#F3F5F7"><title>TrainMe: offline</title>
<style>html,body{margin:0;min-height:100%;background:#F3F5F7;color:#101828;font:16px/1.5 -apple-system,system-ui,sans-serif}
main{max-width:28rem;margin:0 auto;padding:max(2rem,env(safe-area-inset-top)) 1.5rem 2rem}
nav{display:grid;gap:.75rem;margin-top:1.5rem}
button,a{display:flex;align-items:center;justify-content:center;box-sizing:border-box;min-height:2.75rem;padding:0 1.25rem;border-radius:14px;font:600 1rem system-ui,sans-serif;text-decoration:none}
button{border:1px solid #E4E7EC;background:#fff;color:#101828}
a{border:1px solid #E4E7EC;background:#fff;color:#101828}a.primary{border:0;background:#0E4F55;color:#fff}</style>
</head><body><main><h1>TrainMe</h1><p>${OFFLINE_TEXT}</p>
<nav><button type="button" onclick="location.reload()">Reload</button>
<a class="primary" href="/workout">Back to your workout</a><a href="/">Home</a></nav></main></body></html>`;
  return new Response(body, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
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

/**
 * Network-first page load. Returns the response for respondWith and `saved`, which resolves true
 * once a good (cacheable) network copy of this page has been stored, false otherwise.
 */
function networkFirst(request) {
  const key = pageKey(request.url);
  const cacheP = caches.open(CACHE_NAME);
  const network = fetch(request).then(async (res) => {
    let saved = false;
    if (shouldCache(responseInfo(res), "navigate")) {
      saved = await (await cacheP).put(key, res.clone()).then(() => true, () => false);
    }
    return { res, saved };
  });
  network.catch(() => undefined); // a late failure after the cached copy was shown is not an error
  const response = (async () => {
    const cache = await cacheP;
    let timer;
    const slow = new Promise((resolve) => { timer = setTimeout(resolve, NAVIGATION_TIMEOUT_MS); });
    try {
      const first = await Promise.race([network, slow.then(() => null)]);
      if (first) return first.res;
      // Weak signal: show the saved copy if there is one, else keep waiting for the network.
      return (await cache.match(key)) || (await network).res;
    } catch {
      return (await cache.match(key)) || offlineResponse();
    } finally {
      clearTimeout(timer);
    }
  })();
  const saved = network.then((r) => r.saved, () => false);
  return { response, saved };
}

self.addEventListener("fetch", (event) => {
  const route = classify(event.request, self.location.origin);
  if (route === "static") event.respondWith(cacheFirst(event.request));
  else if (route === "navigate") {
    const { response, saved } = networkFirst(event.request);
    event.respondWith(response);
    // Signed in and online (this page came back good): make sure / and /workout are saved too.
    event.waitUntil(saved.then((ok) => (ok ? warmMissingPages() : undefined)).catch(() => undefined));
  }
  // "ignore": no respondWith, the browser goes to the network as usual.
});

/** Only our own pages (same origin, inside this worker's scope) may warm or clear the cache. */
function fromOurPage(event) {
  const source = event.source;
  if (event.origin && event.origin !== self.location.origin) return false;
  if (!source || typeof source.url !== "string") return false;
  try {
    const scope = (self.registration && self.registration.scope) || `${self.location.origin}/`;
    return new URL(source.url).origin === self.location.origin && source.url.startsWith(scope);
  } catch {
    return false;
  }
}

self.addEventListener("message", (event) => {
  const type = messageType(event.data);
  if (!type || !fromOurPage(event)) return;
  event.waitUntil((type === "warm" ? warmMissingPages() : clearPages()).catch(() => undefined));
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
