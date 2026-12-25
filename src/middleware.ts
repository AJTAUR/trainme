import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

const PUBLIC_EXACT = new Set([
  "/login", "/api/login", "/api/push/fire", "/manifest.webmanifest", "/sw.js", "/favicon.ico",
  // One-time setup: guarded by the x-setup-token header instead of a session (src/lib/setup).
  "/setup", "/api/setup/status", "/api/setup/migrate", "/api/setup/exercises", "/api/setup/owner",
  "/api/setup/reset-password",
]);
const PUBLIC_PREFIX = ["/icons/", "/_next/"];

function isPublic(pathname: string): boolean {
  return PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIX.some((p) => pathname.startsWith(p));
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (isPublic(pathname)) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token && (await verifySessionToken(token))) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
