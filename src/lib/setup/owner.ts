import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { hashPassword } from "@/lib/auth";
import { rowsOf } from "./status";

export const OWNER_PASSWORD_MIN = 10;
export const OWNER_PASSWORD_MAX = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type OwnerResult =
  | { status: 201; body: { ok: true; email: string } }
  | { status: 400 | 409; body: { error: string } };

/** Validation only; the messages never contain the password. */
export function validateOwnerInput(input: unknown): { email: string; password: string } | { error: string } {
  const { email, password } = (input && typeof input === "object" ? input : {}) as { email?: unknown; password?: unknown };
  const e = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!e || e.length > 254 || !EMAIL_RE.test(e)) return { error: "Enter a valid email address." };
  if (typeof password !== "string" || password.length < OWNER_PASSWORD_MIN) {
    return { error: `The password must be at least ${OWNER_PASSWORD_MIN} characters.` };
  }
  if (password.length > OWNER_PASSWORD_MAX) return { error: `The password must be at most ${OWNER_PASSWORD_MAX} characters.` };
  return { email: e, password };
}

export const ALREADY_COMPLETE = "Setup is already complete: a login already exists. Use the normal sign-in page.";

/**
 * Creates the one owner login, only while the users table is empty (afterwards: 409, forever).
 * The "where not exists" only narrows the race: two concurrent requests can both see an empty
 * table. What guarantees a single login is the users_single_owner unique index (migration 0005):
 * the loser's insert fails with 23505, which the handler answers with 409.
 * No settings row: getOwnerContext creates it when needed.
 */
export async function createOwner(db: Db, input: unknown): Promise<OwnerResult> {
  const [existing] = rowsOf<{ id: string }>(await db.execute(sql`select id from users limit 1`));
  if (existing) return { status: 409, body: { error: ALREADY_COMPLETE } };
  const v = validateOwnerInput(input);
  if ("error" in v) return { status: 400, body: { error: v.error } };
  const passwordHash = await hashPassword(v.password);
  const inserted = rowsOf<{ id: string }>(await db.execute(sql`
    insert into users (email, password_hash)
    select ${v.email}, ${passwordHash}
    where not exists (select 1 from users)
    returning id`));
  if (inserted.length === 0) return { status: 409, body: { error: ALREADY_COMPLETE } };
  return { status: 201, body: { ok: true, email: v.email } };
}
