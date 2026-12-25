// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as ts from "./swStrategy";
import type { SwRequestInfo, SwResponseInfo, SwRoute } from "./swStrategy";

const ORIGIN = "https://trainme.example";
const SW_SOURCE = readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");

type Handler = (event: unknown) => void;
type FakeCache = {
  store: Map<string, Response>;
  put: (req: unknown, res: Response) => Promise<void>;
} & Record<string, unknown>;
type SwExports = Pick<typeof ts, "classify" | "shouldCache" | "missingPrecachePages" | "messageType"> & {
  CACHE_NAME: string; PRECACHE_PAGES: string[]; OFFLINE_TEXT: string;
};

/** Runs public/sw.js in a sandbox with a fake `self`, `caches` and `fetch`. */
function loadServiceWorker(fetchImpl: (input: unknown, init?: RequestInit) => Promise<Response>) {
  const handlers: Record<string, Handler> = {};
  const fetchSpy = vi.fn(fetchImpl);
  const opened = new Map<string, FakeCache>();
  const keyOf = (req: unknown) => new URL(typeof req === "string" ? req : (req as { url: string }).url, ORIGIN).href;
  const makeCache = (): FakeCache => {
    const store = new Map<string, Response>();
    return {
      store,
      match: async (req: unknown) => store.get(keyOf(req))?.clone(),
      put: async (req: unknown, res: Response) => { store.set(keyOf(req), res); },
      // Like the real Cache.add: rejects on a failed fetch or a non-ok answer.
      add: async (req: unknown) => {
        const res = await fetchSpy(req);
        if (!res.ok) throw new TypeError("bad status");
        store.set(keyOf(req), res);
      },
      keys: async () => [...store.keys()].map((url) => ({ url })),
      delete: async (req: unknown) => store.delete(keyOf(req)),
    };
  };
  const caches = {
    open: async (name: string) => { if (!opened.has(name)) opened.set(name, makeCache()); return opened.get(name)!; },
    keys: async () => [...opened.keys()],
    delete: async (name: string) => opened.delete(name),
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Handler) => { handlers[type] = fn; },
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined), matchAll: vi.fn(async () => []), openWindow: vi.fn() },
    registration: { scope: `${ORIGIN}/`, showNotification: vi.fn(async () => undefined) },
  };
  const exported = new Function(
    "self", "caches", "fetch",
    `${SW_SOURCE}\n;return { classify, shouldCache, missingPrecachePages, messageType, CACHE_NAME, PRECACHE_PAGES, OFFLINE_TEXT };`,
  )(self, caches, fetchSpy) as SwExports;
  /** Paths of every fetch the worker made (navigations, warm-ups, assets). */
  const fetchedPaths = () => fetchSpy.mock.calls.map(([input]) =>
    new URL(typeof input === "string" ? input : (input as { url: string }).url, ORIGIN).pathname);
  const pageCache = () => opened.get(exported.CACHE_NAME);
  return { handlers, caches, opened, self, fetchSpy, fetchedPaths, pageCache, ...exported };
}
type Sw = ReturnType<typeof loadServiceWorker>;

/**
 * Dispatches a fetch event; resolves with the response passed to respondWith (or null if not handled)
 * once every waitUntil promise (background warm-up) has settled too.
 */
async function dispatchFetch(sw: Sw, request: SwRequestInfo) {
  let responded = null as Promise<Response> | null;
  const waits: Promise<unknown>[] = [];
  sw.handlers.fetch({
    request,
    respondWith: (p: Promise<Response>) => { responded = p; },
    waitUntil: (p: Promise<unknown>) => { waits.push(p); },
  });
  const res = responded ? await responded : null;
  await Promise.all(waits);
  return res;
}

async function dispatchMessage(sw: Sw, data: unknown, source: unknown, origin = ORIGIN) {
  const waits: Promise<unknown>[] = [];
  sw.handlers.message({ data, source, origin, ports: [], waitUntil: (p: Promise<unknown>) => { waits.push(p); } });
  await Promise.all(waits);
}

const pathOf = (input: unknown) => new URL(typeof input === "string" ? input : (input as { url: string }).url, ORIGIN).pathname;

async function dispatchLifecycle(sw: ReturnType<typeof loadServiceWorker>, type: "install" | "activate") {
  const waits: Promise<unknown>[] = [];
  sw.handlers[type]({ waitUntil: (p: Promise<unknown>) => { waits.push(p); } });
  await Promise.all(waits);
}

const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init });

const req = (p: string, mode = "no-cors", method = "GET"): SwRequestInfo => ({ url: new URL(p, ORIGIN).href, mode, method });

const classifyCases: [SwRequestInfo, SwRoute][] = [
  [req("/_next/static/chunks/app-123.js"), "static"],
  [req("/_next/static/css/a.css", "cors"), "static"],
  [req("/icons/icon-192.png"), "static"],
  [req("/workout", "navigate"), "navigate"],
  [req("/", "navigate"), "navigate"],
  [req("/history?month=2026-12", "navigate"), "navigate"],
  [req("/api/templates", "cors"), "ignore"],
  [req("/api/templates", "navigate"), "ignore"],
  [req("/login", "navigate"), "ignore"],
  [req("/logout", "navigate"), "ignore"],
  [req("/setup", "navigate"), "ignore"],
  [req("/setup/x", "navigate"), "ignore"],
  [req("/api/setup/status", "cors"), "ignore"],
  [req("/workout", "navigate", "POST"), "ignore"],
  [req("/_next/static/chunks/x.js", "no-cors", "POST"), "ignore"],
  [{ url: "https://cdn.example.com/_next/static/x.js", mode: "no-cors", method: "GET" }, "ignore"],
  [{ url: "https://cdn.example.com/page", mode: "navigate", method: "GET" }, "ignore"],
  [req("/workout?_rsc=abc", "cors"), "ignore"],
  [req("/sw.js"), "ignore"],
  [req("/manifest.webmanifest"), "ignore"],
  [req("/loginx", "navigate"), "navigate"],
];

const ok: SwResponseInfo = { ok: true, redirected: false, type: "basic", contentType: "text/html; charset=utf-8" };
const shouldCacheCases: [SwResponseInfo, SwRoute, boolean][] = [
  [ok, "navigate", true],
  [ok, "static", true],
  [{ ...ok, contentType: "application/javascript" }, "static", true],
  [{ ...ok, contentType: "application/json" }, "navigate", false],
  [{ ...ok, contentType: null }, "navigate", false],
  [{ ...ok, ok: false }, "navigate", false],
  [{ ...ok, ok: false }, "static", false],
  [{ ...ok, redirected: true }, "navigate", false],
  [{ ...ok, type: "opaqueredirect", ok: false }, "navigate", false],
  [{ ...ok, type: "opaque" }, "static", false],
  [{ ...ok, type: "cors" }, "static", false],
  [ok, "ignore", false],
];

const missingCases: [string[], string[], string[]][] = [
  [[], ["/workout", "/"], ["/workout", "/"]],
  [[`${ORIGIN}/`], ["/workout", "/"], ["/workout"]],
  [[`${ORIGIN}/workout`, `${ORIGIN}/`], ["/workout", "/"], []],
  [[`${ORIGIN}/workout`, `${ORIGIN}/_next/static/chunks/a.js`], ["/workout", "/"], ["/"]],
  [[`${ORIGIN}/workouts`, `${ORIGIN}/history`], ["/workout", "/"], ["/workout", "/"]],
  [["not a url"], ["/workout"], ["/workout"]],
];

const messageCases: [unknown, "warm" | "clear" | null][] = [
  [{ type: "warm" }, "warm"],
  [{ type: "clear" }, "clear"],
  [{ type: "WARM" }, null],
  [{ type: "other" }, null],
  ["warm", null],
  [null, null],
  [undefined, null],
  [{}, null],
];

describe.each([
  ["src/lib/swStrategy.ts", () => ts],
  ["public/sw.js", () => loadServiceWorker(async () => html("")) as Pick<typeof ts, "classify" | "shouldCache" | "missingPrecachePages" | "messageType">],
])("%s routing decisions", (_name, impl) => {
  it.each(missingCases)("missingPrecachePages %j %j -> %j", (cached, pages, expected) => {
    expect(impl().missingPrecachePages(cached, pages)).toEqual(expected);
  });
  it.each(messageCases)("messageType %j -> %s", (data, expected) => {
    expect(impl().messageType(data)).toBe(expected);
  });
  it.each(classifyCases)("classify %j -> %s", (request, expected) => {
    expect(impl().classify(request, ORIGIN)).toBe(expected);
  });
  it.each(shouldCacheCases)("shouldCache %j as %s -> %s", (response, route, expected) => {
    expect(impl().shouldCache(response, route)).toBe(expected);
  });
});

describe("public/sw.js fetch handling", () => {
  it("serves the last good copy of a page when offline", async () => {
    let online = true;
    const sw = loadServiceWorker(async () => {
      if (!online) throw new TypeError("Failed to fetch");
      return html("<p>workout v1</p>");
    });
    const first = await dispatchFetch(sw, req("/workout", "navigate"));
    expect(await first!.text()).toBe("<p>workout v1</p>");
    online = false;
    const offline = await dispatchFetch(sw, req("/workout?start=t1", "navigate"));
    expect(await offline!.text()).toBe("<p>workout v1</p>");
  });

  it("does not cache redirects (expired login) or error pages", async () => {
    let online = true;
    let answer = () => html("<p>login</p>");
    const sw = loadServiceWorker(async () => { if (!online) throw new TypeError("offline"); return answer(); });
    const redirected = html("<p>login</p>");
    Object.defineProperty(redirected, "redirected", { value: true });
    answer = () => redirected;
    await dispatchFetch(sw, req("/history", "navigate"));
    answer = () => html("oops", { status: 500 });
    await dispatchFetch(sw, req("/settings", "navigate"));
    online = false;
    for (const page of ["/history", "/settings"]) {
      const res = await dispatchFetch(sw, req(page, "navigate"));
      expect(await res!.text()).toContain(sw.OFFLINE_TEXT); // the offline page, not the login or error page
    }
  });

  it("serves static assets cache-first", async () => {
    const sw = loadServiceWorker(async () => new Response("js", { headers: { "content-type": "application/javascript" } }));
    await dispatchFetch(sw, req("/_next/static/chunks/a.js"));
    await dispatchFetch(sw, req("/_next/static/chunks/a.js"));
    expect(sw.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("leaves API calls, login and POSTs to the network (no respondWith)", async () => {
    const sw = loadServiceWorker(async () => html(""));
    expect(await dispatchFetch(sw, req("/api/templates", "cors"))).toBeNull();
    expect(await dispatchFetch(sw, req("/login", "navigate"))).toBeNull();
    expect(await dispatchFetch(sw, req("/api/sync", "cors", "POST"))).toBeNull();
    expect(sw.fetchSpy).not.toHaveBeenCalled();
  });

  it("precaches /workout, / and their build assets on install, and installs even when offline", async () => {
    const sw = loadServiceWorker(async (input) => {
      const url = typeof input === "string" ? input : (input as { url: string }).url;
      if (url.startsWith("/_next/")) return new Response("asset");
      return html(`<script src="/_next/static/chunks/main-1.js"></script><link href="/_next/static/css/app.css">`);
    });
    await dispatchLifecycle(sw, "install");
    const cache = sw.opened.get(sw.CACHE_NAME)!;
    expect([...cache.store.keys()].sort()).toEqual([
      `${ORIGIN}/`, `${ORIGIN}/_next/static/chunks/main-1.js`, `${ORIGIN}/_next/static/css/app.css`, `${ORIGIN}/workout`,
    ].sort());

    const offline = loadServiceWorker(async () => { throw new TypeError("offline"); });
    await expect(dispatchLifecycle(offline, "install")).resolves.toBeUndefined();
    expect(offline.self.skipWaiting).toHaveBeenCalled();
  });

  it("deletes older TrainMe caches on activate (v1 included, now on v2)", async () => {
    const sw = loadServiceWorker(async () => html(""));
    expect(sw.CACHE_NAME).toBe("trainme-shell-v2");
    await sw.caches.open("trainme-shell-v0");
    await sw.caches.open("trainme-shell-v1");
    await sw.caches.open(sw.CACHE_NAME);
    await sw.caches.open("someone-else");
    await dispatchLifecycle(sw, "activate");
    expect((await sw.caches.keys()).sort()).toEqual([sw.CACHE_NAME, "someone-else"].sort());
    expect(sw.self.clients.claim).toHaveBeenCalled();
  });

  it("keeps the push and notificationclick handlers", () => {
    const sw = loadServiceWorker(async () => html(""));
    expect(typeof sw.handlers.push).toBe("function");
    expect(typeof sw.handlers.notificationclick).toBe("function");
  });
});

describe("public/sw.js and src/lib/swStrategy.ts share their constants", () => {
  it("same precache pages and offline text", () => {
    const sw = loadServiceWorker(async () => html(""));
    expect(sw.PRECACHE_PAGES).toEqual(ts.PRECACHE_PAGES);
    expect(sw.OFFLINE_TEXT).toBe(ts.OFFLINE_TEXT);
  });
});

/** A signed-in server: pages answer HTML that references one build asset per page. */
function signedInServer(opts: { online?: () => boolean; answer?: (path: string) => Response | undefined } = {}) {
  return async (input: unknown) => {
    if (opts.online && !opts.online()) throw new TypeError("Failed to fetch");
    const path = pathOf(input);
    const custom = opts.answer?.(path);
    if (custom) return custom;
    if (path.startsWith("/_next/")) return new Response("asset", { headers: { "content-type": "application/javascript" } });
    const name = path === "/" ? "home" : path.slice(1);
    return html(`<p>${name}</p><script src="/_next/static/chunks/${name}-1.js"></script>`);
  };
}

const redirectedLogin = () => {
  const r = html("<p>login</p>");
  Object.defineProperty(r, "redirected", { value: true });
  return r;
};

describe("public/sw.js warms the offline shell after sign-in", () => {
  it("(i) a good navigation to / warms the missing /workout page and its build assets", async () => {
    const sw = loadServiceWorker(signedInServer());
    const res = await dispatchFetch(sw, req("/", "navigate"));
    expect(await res!.text()).toContain("home");
    expect(sw.fetchedPaths()).toContain("/workout");
    const keys = [...sw.pageCache()!.store.keys()];
    expect(keys).toContain(`${ORIGIN}/workout`);
    expect(keys).toContain(`${ORIGIN}/_next/static/chunks/workout-1.js`);
    const warmCall = sw.fetchSpy.mock.calls.find(([i]) => pathOf(i) === "/workout")!;
    expect(warmCall[1]).toMatchObject({ credentials: "same-origin" });
  });

  it("(ii) a redirected or non-HTML warm answer is not cached", async () => {
    for (const bad of [redirectedLogin, () => Response.json({ error: "x" }), () => html("oops", { status: 500 })]) {
      const sw = loadServiceWorker(signedInServer({ answer: (p) => (p === "/workout" ? bad() : undefined) }));
      await dispatchFetch(sw, req("/", "navigate"));
      expect(sw.fetchedPaths()).toContain("/workout");
      expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(false);
    }
  });

  it("(iii) pages already cached are not fetched again", async () => {
    const sw = loadServiceWorker(signedInServer());
    await (await sw.caches.open(sw.CACHE_NAME)).put(`${ORIGIN}/workout`, html("<p>old workout</p>"));
    await dispatchFetch(sw, req("/", "navigate"));
    expect(sw.fetchedPaths()).toEqual(["/"]);
  });

  it("(iv) a redirected (signed-out) or uncacheable navigation does not warm", async () => {
    const signedOut = loadServiceWorker(async () => redirectedLogin());
    await dispatchFetch(signedOut, req("/", "navigate"));
    expect(signedOut.fetchedPaths()).toEqual(["/"]);
    const error = loadServiceWorker(async () => html("oops", { status: 500 }));
    await dispatchFetch(error, req("/history", "navigate"));
    expect(error.fetchedPaths()).toEqual(["/history"]);
    const login = loadServiceWorker(signedInServer());
    await dispatchFetch(login, req("/login", "navigate"));
    expect(login.fetchedPaths()).toEqual([]);
  });

  it("(v) going offline during the warm-up is swallowed; the page still answers", async () => {
    const sw = loadServiceWorker(signedInServer({ answer: (p) => { if (p === "/workout") throw new TypeError("offline"); return undefined; } }));
    const res = await dispatchFetch(sw, req("/", "navigate"));
    expect(await res!.text()).toContain("home");
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(false);
  });

  it("warms each page at most once per worker lifetime and never re-entrantly", async () => {
    const sw = loadServiceWorker(signedInServer());
    await Promise.all([dispatchFetch(sw, req("/", "navigate")), dispatchFetch(sw, req("/history", "navigate"))]);
    expect(sw.fetchedPaths().filter((p) => p === "/workout")).toHaveLength(1);
    sw.pageCache()!.store.delete(`${ORIGIN}/workout`); // evicted behind our back
    await dispatchFetch(sw, req("/history", "navigate"));
    expect(sw.fetchedPaths().filter((p) => p === "/workout")).toHaveLength(1);
  });

  it("a failed warm-up is retried on the next good navigation (e.g. right after signing in)", async () => {
    let signedIn = false;
    const sw = loadServiceWorker(signedInServer({ answer: (p) => (p === "/workout" && !signedIn ? redirectedLogin() : undefined) }));
    await dispatchFetch(sw, req("/", "navigate"));
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(false);
    signedIn = true;
    await dispatchFetch(sw, req("/", "navigate"));
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(true);
  });
});

describe("public/sw.js messages from the page", () => {
  const client = { id: "c1", url: `${ORIGIN}/`, type: "window" };

  it("(vi) {type: 'warm'} from one of our pages warms the shell", async () => {
    const sw = loadServiceWorker(signedInServer());
    await dispatchMessage(sw, { type: "warm" }, client);
    expect(sw.fetchedPaths().sort()).toEqual(expect.arrayContaining(["/", "/workout"]));
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(true);
    expect(sw.pageCache()!.store.has(`${ORIGIN}/`)).toBe(true);
  });

  it("(vi) ignores other message types and senders that are not our pages", async () => {
    const sw = loadServiceWorker(signedInServer());
    await dispatchMessage(sw, { type: "other" }, client);
    await dispatchMessage(sw, "warm", client);
    await dispatchMessage(sw, { type: "warm" }, null);
    await dispatchMessage(sw, { type: "warm" }, { id: "x", url: "https://evil.example/" });
    await dispatchMessage(sw, { type: "warm" }, client, "https://evil.example");
    expect(sw.fetchSpy).not.toHaveBeenCalled();
  });

  it("(vii) {type: 'clear'} drops every cached page (log out) and later warm-ups start over", async () => {
    const sw = loadServiceWorker(signedInServer());
    await dispatchMessage(sw, { type: "warm" }, client);
    await dispatchFetch(sw, req("/history", "navigate"));
    await dispatchMessage(sw, { type: "clear" }, client);
    const left = [...sw.pageCache()!.store.keys()];
    expect(left.filter((k) => !new URL(k).pathname.startsWith("/_next/static/"))).toEqual([]);
    await dispatchMessage(sw, { type: "warm" }, client);
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(true);
  });

  it("(vii) clear from a stranger is ignored", async () => {
    const sw = loadServiceWorker(signedInServer());
    await dispatchMessage(sw, { type: "warm" }, client);
    await dispatchMessage(sw, { type: "clear" }, { id: "x", url: "https://evil.example/" });
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(true);
  });
});

describe("public/sw.js offline page", () => {
  it("(viii) offline with nothing cached answers a small light HTML page with Reload, and never caches it", async () => {
    const sw = loadServiceWorker(async () => { throw new TypeError("Failed to fetch"); });
    const res = await dispatchFetch(sw, req("/workout", "navigate"));
    expect(res!.status).toBe(200);
    expect(res!.headers.get("content-type")).toMatch(/text\/html/);
    const body = await res!.text();
    expect(body).toContain("Can't reach TrainMe (no signal, or the server is down). Your workout is saved on this phone. Your workout screen works offline; other screens need signal.");
    expect(body).toMatch(/<button[^>]*>Reload<\/button>/);
    // Not a dead end in the Home Screen app (no back button): both links lead to saved pages.
    expect(body).toMatch(/<a [^>]*href="\/workout"[^>]*>Back to your workout<\/a>/);
    expect(body).toMatch(/<a [^>]*href="\/"[^>]*>Home<\/a>/);
    expect(body).toMatch(/min-height:\s*2\.75rem/); // 44px tap targets
    expect(body).toMatch(/background:\s*#F3F5F7/i);
    expect(body).toContain('content="light"');
    expect(sw.OFFLINE_TEXT).toBe("Can't reach TrainMe (no signal, or the server is down). Your workout is saved on this phone. Your workout screen works offline; other screens need signal.");
    expect([...(sw.pageCache()?.store.keys() ?? [])]).toEqual([]);
  });

  it("(viii) a cached copy still wins over the offline page", async () => {
    let online = true;
    const sw = loadServiceWorker(signedInServer({ online: () => online }));
    await dispatchFetch(sw, req("/workout", "navigate"));
    online = false;
    expect(await (await dispatchFetch(sw, req("/workout", "navigate")))!.text()).toContain("workout");
    expect(await (await dispatchFetch(sw, req("/workout", "navigate")))!.text()).not.toContain(sw.OFFLINE_TEXT);
  });
});

describe("public/sw.js warm-up is all or nothing", () => {
  const chunk = `${ORIGIN}/_next/static/chunks/workout-1.js`;

  it("a page whose build asset failed is not cached (nor marked warmed) and is retried on the next navigation", async () => {
    let assetOk = false;
    const sw = loadServiceWorker(signedInServer({
      answer: (p) => { if (p === "/_next/static/chunks/workout-1.js" && !assetOk) throw new TypeError("signal dropped"); return undefined; },
    }));
    await dispatchFetch(sw, req("/", "navigate"));
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(false);
    assetOk = true;
    await dispatchFetch(sw, req("/", "navigate"));
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(true);
    expect(sw.pageCache()!.store.has(chunk)).toBe(true);
  });

  it("a non-ok asset answer also keeps the page out", async () => {
    const sw = loadServiceWorker(signedInServer({
      answer: (p) => (p === "/_next/static/chunks/workout-1.js" ? new Response("gone", { status: 404 }) : undefined),
    }));
    await dispatchFetch(sw, req("/", "navigate"));
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(false);
  });

  it("assets already cached are not fetched again", async () => {
    const sw = loadServiceWorker(signedInServer());
    await (await sw.caches.open(sw.CACHE_NAME)).put(chunk, new Response("asset"));
    await dispatchFetch(sw, req("/", "navigate"));
    expect(sw.fetchedPaths()).not.toContain("/_next/static/chunks/workout-1.js");
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(true);
  });

  it("a clear during the asset download keeps the page out", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    const client = { id: "c1", url: `${ORIGIN}/` };
    const sw = loadServiceWorker(signedInServer({
      answer: (p) => (p === "/_next/static/chunks/workout-1.js" ? (held.then(() => undefined) as never) : undefined),
    }));
    // The fake server answers synchronously; hold the asset by wrapping fetch for that one path.
    const inner = sw.fetchSpy.getMockImplementation()!;
    sw.fetchSpy.mockImplementation(async (input: unknown, init?: RequestInit) => {
      if (pathOf(input) === "/_next/static/chunks/workout-1.js") await held;
      return inner(input, init);
    });
    const nav = dispatchFetch(sw, req("/", "navigate"));
    await new Promise((r) => setTimeout(r, 10));
    await dispatchMessage(sw, { type: "clear" }, client);
    release();
    await nav;
    expect(sw.pageCache()!.store.has(`${ORIGIN}/workout`)).toBe(false);
  });

  it("a clear that lands while the page is being stored removes it again", async () => {
    const client = { id: "c1", url: `${ORIGIN}/` };
    const sw = loadServiceWorker(signedInServer());
    const cache = (await sw.caches.open(sw.CACHE_NAME)) as FakeCache;
    const put = cache.put;
    cache.put = async (r: unknown, res: Response) => {
      if (pathOf(r) === "/workout") {
        void dispatchMessage(sw, { type: "clear" }, client); // logout lists the keys before this put lands
        await new Promise((t) => setTimeout(t, 5));
      }
      return put(r, res);
    };
    await dispatchFetch(sw, req("/", "navigate"));
    await new Promise((t) => setTimeout(t, 10));
    expect(cache.store.has(`${ORIGIN}/workout`)).toBe(false);
  });
});
