/**
 * Caching decisions of the service worker (public/sw.js), as plain functions so they can be tested.
 *
 * public/sw.js is a hand-written plain-JS file that carries a copy of these two functions;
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

const NEVER_CACHED = ["/api", "/login", "/logout"];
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
