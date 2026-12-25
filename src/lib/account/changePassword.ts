import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { checkLoginAllowed, hashPassword, recordFailedLogin, verifyPassword } from "@/lib/auth";

export const NEW_PASSWORD_MIN = 10;
export const NEW_PASSWORD_MAX = 200;

export type ChangePasswordResult =
  | { status: 200; body: { ok: true } }
  | { status: 400 | 401 | 429; body: { error: string } };

const refuse = (status: 400 | 401 | 429, error: string): ChangePasswordResult => ({ status, body: { error } });

/** What is wrong with the new password on its own, or null. */
function newPasswordProblem(password: unknown, email: string): string | null {
  if (typeof password !== "string" || password.length < NEW_PASSWORD_MIN) return `Use at least ${NEW_PASSWORD_MIN} characters.`;
  if (password.length > NEW_PASSWORD_MAX) return `Use at most ${NEW_PASSWORD_MAX} characters.`;
  if (new Set(password).size === 1) return "Do not use one repeated character.";
  if (password.toLowerCase() === email.split("@")[0].toLowerCase()) return "Do not use your email name as the password.";
  return null;
}

/**
 * Changes the password of the signed-in user (userId comes from the session cookie, never from the
 * request body). Wrong current passwords count towards a per-user lock, checked first, so while
 * locked even the right password is refused. Messages never contain a password.
 *
 * Sessions are stateless signed cookies: other devices stay signed in until their cookie expires
 * (30 days). Revoking them would need a database lookup in the edge middleware on every request.
 */
export async function changePassword(db: Db, userId: string, input: unknown, now: Date): Promise<ChangePasswordResult> {
  const { currentPassword, newPassword } = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  if (typeof currentPassword !== "string" || !currentPassword) return refuse(400, "Enter your current password.");

  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) return refuse(401, "Sign in again, then change your password.");

  const key = `pw:${user.id}`;
  if (!(await checkLoginAllowed(db, key, now))) return refuse(429, "Too many wrong attempts. Wait 15 minutes, then try again.");
  if (!(await verifyPassword(currentPassword, user.passwordHash))) {
    await recordFailedLogin(db, key, now);
    return refuse(401, "Your current password is wrong.");
  }

  const problem = newPasswordProblem(newPassword, user.email);
  if (problem) return refuse(400, problem);
  // Compared through the hash: bcrypt reads only 72 bytes, so a change after that is no change.
  if (await verifyPassword(newPassword as string, user.passwordHash)) return refuse(400, "Choose a different password from your current one.");

  const passwordHash = await hashPassword(newPassword as string);
  await db.update(users).set({ passwordHash }).where(eq(users.id, user.id));
  return { status: 200, body: { ok: true } };
}
