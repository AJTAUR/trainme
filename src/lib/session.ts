// Edge-safe: jose, WebCrypto and pure URL helpers only (no Node built-ins / bcrypt / DB client). Imported by middleware.
import { SignJWT, jwtVerify } from "jose";
import { DB_PASSWORD_MIN_LENGTH, databaseCredentials, type DatabaseEnv } from "@/db/driver";

export const SESSION_COOKIE = "trainme_session";
export const SESSION_MAX_AGE_SEC = 30 * 24 * 60 * 60;

/** The .env.example value; also anything still containing "replace" is a placeholder. */
const EXAMPLE_PLACEHOLDER = "replace-me-with-the-output-of-openssl-rand-base64-48";
export const SESSION_SECRET_MIN_LENGTH = 40; // `openssl rand -base64 48` prints 64 characters
const SECRET_RULE = `SESSION_SECRET must be a random string of at least ${SESSION_SECRET_MIN_LENGTH} characters (run \`openssl rand -base64 48\`), not the example placeholder`;

export type SessionEnv = DatabaseEnv & { SESSION_SECRET?: string };

/** Changing this (or the material below) signs everyone out. */
const DERIVE_MESSAGE = "trainme/session/v1";
const utf8 = (s: string) => new TextEncoder().encode(s);
const hmacKey = (raw: BufferSource, usages: KeyUsage[]) =>
  crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, usages);

// Each variable is named in full so bundlers for the edge runtime can see it.
const processEnv = (): SessionEnv => ({
  SESSION_SECRET: process.env.SESSION_SECRET,
  DATABASE_URL: process.env.DATABASE_URL,
  POSTGRES_URL: process.env.POSTGRES_URL,
});

let cached: { id: string; key: CryptoKey } | undefined;

/**
 * The HS256 key for session cookies (WebCrypto only: middleware runs on the edge runtime).
 * - SESSION_SECRET set: validated and used as is. An invalid value throws; it never falls back.
 * - unset: HMAC-SHA256 keyed with the database "user:password@host", so it is the same on every
 *   instance, ignores query params, and changes when the database password changes.
 * - neither usable: throws, so nothing is ever signed with an empty or guessable key.
 */
export async function resolveSessionKey(env: SessionEnv = processEnv()): Promise<CryptoKey> {
  const secret = env.SESSION_SECRET;
  let id: string;
  let raw: () => Promise<BufferSource>;
  if (secret) {
    if (secret.length < SESSION_SECRET_MIN_LENGTH || secret === EXAMPLE_PLACEHOLDER || /replace/i.test(secret)) {
      throw new Error(`${SECRET_RULE}. Or remove it: it is optional when DATABASE_URL is set`);
    }
    id = `secret:${secret}`;
    raw = async () => utf8(secret);
  } else {
    const db = databaseCredentials(env);
    if (!db) {
      throw new Error(
        `${SECRET_RULE}. Or leave it unset and set DATABASE_URL (or POSTGRES_URL) to an address with a database password of at least ${DB_PASSWORD_MIN_LENGTH} characters`,
      );
    }
    const material = `${db.username}:${db.password}@${db.host}`;
    id = `database:${material}`;
    raw = async () => crypto.subtle.sign("HMAC", await hmacKey(utf8(material), ["sign"]), utf8(DERIVE_MESSAGE));
  }
  if (cached?.id === id) return cached.key;
  const key = await hmacKey(await raw(), ["sign", "verify"]);
  cached = { id, key };
  return key;
}

export async function createSessionToken(userId: string): Promise<string> {
  return new SignJWT({ userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SEC}s`)
    .sign(await resolveSessionKey());
}

export async function verifySessionToken(t: string): Promise<{ userId: string } | null> {
  const key = await resolveSessionKey(); // misconfiguration must fail loudly, not look like "logged out"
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
