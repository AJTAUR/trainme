// Edge-safe: jose only (no bcrypt / DB). Imported by middleware.
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "trainme_session";
export const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;

/** The .env.example value; also anything still containing "replace" is a placeholder. */
const EXAMPLE_PLACEHOLDER = "replace-me-with-the-output-of-openssl-rand-base64-48";
export const SESSION_SECRET_MIN_LENGTH = 40; // `openssl rand -base64 48` prints 64 characters

function secretKey(): Uint8Array {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < SESSION_SECRET_MIN_LENGTH || s === EXAMPLE_PLACEHOLDER || /replace/i.test(s)) {
    throw new Error(
      `SESSION_SECRET must be a random string of at least ${SESSION_SECRET_MIN_LENGTH} characters (run \`openssl rand -base64 48\`), not the example placeholder`,
    );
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
