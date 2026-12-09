// Edge-safe: jose only (no bcrypt / DB). Imported by middleware.
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "trainme_session";
export const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;

function secretKey(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    throw new Error("SESSION_SECRET must be set to a random string of at least 32 characters");
  }
  return new TextEncoder().encode(s);
}

export async function createSessionToken(userId: string): Promise<string> {
  return new SignJWT({ userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SEC}s`)
    .sign(secretKey());
}

export async function verifySessionToken(t: string): Promise<{ userId: string } | null> {
  const key = secretKey(); // misconfiguration must fail loudly, not look like "logged out"
  try {
    const { payload } = await jwtVerify(t, key, { algorithms: ["HS256"] });
    return typeof payload.userId === "string" ? { userId: payload.userId } : null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_MAX_AGE_SEC,
  };
}
