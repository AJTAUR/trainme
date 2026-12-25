import { eq, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { loginAttempts, users } from "@/db/schema";
import { newPasswordProblem } from "@/lib/account/passwordRules";
import { hashPassword } from "@/lib/auth";

export type ResetResult =
  | { status: 200; body: { ok: true } }
  | { status: 400 | 409; body: { error: string } };

export const NO_OWNER_YET = "There is no login yet. Create it in the setup steps instead (there is nothing to reset).";

/**
 * Sets a new password for the one owner login (phone-only "forgot password"). The caller has
 * already passed the setup proof guard. Messages never contain the password. After the change the
 * owner's login throttle is cleared (every address, plus the change-password counter) so the new
 * password works at once; failing to clear it never fails the reset.
 */
export async function resetOwnerPassword(db: Db, input: unknown): Promise<ResetResult> {
  const [owner] = await db.select({ id: users.id, email: users.email }).from(users).limit(1);
  if (!owner) return { status: 409, body: { error: NO_OWNER_YET } };
  const { newPassword } = (input && typeof input === "object" ? input : {}) as { newPassword?: unknown };
  const problem = newPasswordProblem(newPassword, { strict: true, email: owner.email });
  if (problem) return { status: 400, body: { error: problem } };

  const passwordHash = await hashPassword(newPassword as string);
  await db.update(users).set({ passwordHash }).where(eq(users.id, owner.id));
  // Login keys are "<email>|<address>" (loginKey in auth.ts); a prefix test, not LIKE, so no wildcards.
  const prefix = `${owner.email.trim().toLowerCase()}|`;
  await db
    .delete(loginAttempts)
    .where(or(eq(loginAttempts.key, `pw:${owner.id}`), sql`left(${loginAttempts.key}, ${prefix.length}) = ${prefix}`))
    .catch(() => {});
  return { status: 200, body: { ok: true } };
}
