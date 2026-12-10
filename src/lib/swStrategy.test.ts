// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as ts from "./swStrategy";
import type { SwRequestInfo, SwResponseInfo, SwRoute } from "./swStrategy";

const ORIGIN = "https://trainme.example";
const SW_SOURCE = readFileSync(path.resolve(__dirname, "../../public/sw.js"), "utf8");

type Handler = (event: unknown) => void;
type FakeCache = { store: Map<string, Response> } & Record<string, unknown>;

/** Runs public/sw.js in a sandbox with a fake `self`, `caches` and `fetch`. */
function loadServiceWorker(fetchImpl: (input: unknown) => Promise<Response>) {
  const handlers: Record<string, Handler> = {};
  const opened = new Map<string, FakeCache>();
  const keyOf = (req: unknown) => new URL(typeof req === "string" ? req : (req as { url: string }).url, ORIGIN).href;
  const makeCache = (): FakeCache => {
    const store = new Map<string, Response>();
    return {
      store,
      match: async (req: unknown) => store.get(keyOf(req))?.clone(),
      put: async (req: unknown, res: Response) => { store.set(keyOf(req), res); },
      add: async (req: unknown) => { const res = await fetchImpl(req); if (res.ok) store.set(keyOf(req), res); },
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
    registration: { showNotification: vi.fn(async () => undefined) },
  };
  const fetchSpy = vi.fn(fetchImpl);
  const exported = new Function("self", "caches", "fetch", `${SW_SOURCE}\n;return { classify, shouldCache, CACHE_NAME };`)(
    self, caches, fetchSpy,
  ) as { classify: typeof ts.classify; shouldCache: typeof ts.shouldCache; CACHE_NAME: string };
  return { handlers, caches, opened, self, fetchSpy, ...exported };
}

/** Dispatches a fetch event; resolves with the response passed to respondWith, or null if not handled. */
async function dispatchFetch(sw: ReturnType<typeof loadServiceWorker>, request: SwRequestInfo) {
  let responded = null as Promise<Response> | null;
  sw.handlers.fetch({ request, respondWith: (p: Promise<Response>) => { responded = p; }, waitUntil: () => undefined });
  return responded ? await responded : null;
}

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

describe.each([
  ["src/lib/swStrategy.ts", () => ts],
  ["public/sw.js", () => loadServiceWorker(async () => html("")) as Pick<typeof ts, "classify" | "shouldCache">],
])("%s routing decisions", (_name, impl) => {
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
    await expect(dispatchFetch(sw, req("/history", "navigate"))).rejects.toThrow();
    await expect(dispatchFetch(sw, req("/settings", "navigate"))).rejects.toThrow();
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

  it("deletes older TrainMe caches on activate", async () => {
    const sw = loadServiceWorker(async () => html(""));
    await sw.caches.open("trainme-shell-v0");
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
