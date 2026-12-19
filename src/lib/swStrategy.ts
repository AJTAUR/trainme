/**
 * Caching decisions of the service worker (public/sw.js), as plain functions so they can be tested.
 *
 * public/sw.js is a hand-written plain-JS file that carries a copy of these functions and constants
 * (classify, shouldCache, missingPrecachePages, messageType, PRECACHE_PAGES, OFFLINE_TEXT);
 * src/lib/swStrategy.test.ts runs the SAME table of cases against both copies, so they cannot drift.
 *
 * - "static":   hashed build assets and icons; cache-first (their URLs change when their content does).
 * - "navigate": page loads (HTML); network-first, falling back to the last good cached copy of that URL,
 *               so the Home Screen app reopens to /workout with no signal.
 * - "ignore":   everything else (API calls, login/logout, non-GET, other origins): the network only.
 */
export type SwRoute = "static" | "navigate" | "ignore";

export type SwRequestInfo = { url: string; mode: string; method: string };
export type SwResponseInfo = { ok: boolean; redirected: boolean; type: string; contentType?: string | null };

const NEVER_CACHED = ["/api", "/login", "/logout", "/setup"];
const STATIC_PREFIXES = ["/_next/static/", "/icons/"];

export function classify(request: SwRequestInfo, origin: string): SwRoute {
  if (request.method !== "GET") return "ignore";
  let url: URL;
  try { url = new URL(request.url); } catch { return "ignore"; }
  if (url.origin !== origin) return "ignore";
  const path = url.pathname;
  if (NEVER_CACHED.some((p) => path === p || path.startsWith(`${p}/`))) return "ignore";
  if (STATIC_PREFIXES.some((p) => path.startsWith(p))) return "static";
  if (request.mode === "navigate") return "navigate";
  return "ignore";
}

/** Only complete, same-origin, non-redirected answers are kept; pages must be HTML. */
export function shouldCache(response: SwResponseInfo, route: SwRoute): boolean {
  if (route === "ignore") return false;
  if (!response.ok || response.redirected || response.type !== "basic") return false;
  if (route === "navigate") return (response.contentType ?? "").toLowerCase().includes("text/html");
  return true;
}

/** Pages kept for offline use: the Home Screen app opens on / and the runner lives on /workout. */
export const PRECACHE_PAGES = ["/workout", "/"];

/** Shown when a page is opened offline and no copy of it was saved yet. Never cached. */
export const OFFLINE_TEXT =
  "Can't reach TrainMe (no signal, or the server is down). Your workout is saved on this phone. Your workout screen works offline; other screens need signal.";

/** Which of `pages` (paths) have no cached copy yet; `cachedUrls` are the cache's full request URLs. */
export function missingPrecachePages(cachedUrls: string[], pages: string[]): string[] {
  const have = new Set<string>();
  for (const u of cachedUrls) {
    try { have.add(new URL(u).pathname); } catch { /* not a URL: ignore */ }
  }
  return pages.filter((p) => !have.has(p));
}

/** The page talks to the worker with {type: "warm"} (save the offline shell) and {type: "clear"} (log out). */
export function messageType(data: unknown): "warm" | "clear" | null {
  if (!data || typeof data !== "object") return null;
  const type = (data as { type?: unknown }).type;
  return type === "warm" || type === "clear" ? type : null;
}
