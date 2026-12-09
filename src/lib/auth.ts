import bcrypt from "bcryptjs";
import { and, count, eq, gt } from "drizzle-orm";
import type { Db } from "@/db/client";
import { loginAttempts } from "@/db/schema";

export { createSessionToken, verifySessionToken, SESSION_COOKIE, sessionCookieOptions } from "./session";

const BCRYPT_ROUNDS = 12;
export const MAX_FAILED_ATTEMPTS = 5;
export const WINDOW_MS = 15 * 60 * 1000;

/** Valid-format hash of a random string, compared against when the user does not exist. */
export const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", BCRYPT_ROUNDS);

export function hashPassword(pw: string): Promise<string> {
  return bcrypt.hash(pw, BCRYPT_ROUNDS);
}

export async function verifyPassword(pw: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(pw, hash);
  } catch {
    return false;
  }
}

/** False once MAX_FAILED_ATTEMPTS failures fall inside the window ending at `now`. */
export async function checkLoginAllowed(db: Db, key: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - WINDOW_MS);
  const [row] = await db
    .select({ n: count() })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.key, key), gt(loginAttempts.attemptedAt, since)));
  return (row?.n ?? 0) < MAX_FAILED_ATTEMPTS;
}

export async function recordFailedLogin(db: Db, key: string, now: Date): Promise<void> {
  await db.insert(loginAttempts).values({ key, attemptedAt: now });
}

export function loginKey(email: string, forwardedFor: string | null): string {
  const ip = forwardedFor?.split(",")[0]?.trim() || "unknown";
  return `${email.trim().toLowerCase()}|${ip}`;
}
