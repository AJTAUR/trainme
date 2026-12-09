import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { users } from "@/db/schema";
import {
  DUMMY_HASH, SESSION_COOKIE, checkLoginAllowed, createSessionToken, loginKey,
  recordFailedLogin, sessionCookieOptions, verifyPassword,
} from "@/lib/auth";

export const runtime = "nodejs";

const invalid = () => NextResponse.json({ error: "Invalid email or password" }, { status: 401 });

export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { return invalid(); }
  const { email, password } = (body ?? {}) as { email?: unknown; password?: unknown };
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) return invalid();

  const db = getDb();
  const now = new Date();
  const key = loginKey(email, req.headers.get("x-forwarded-for"));

  if (!(await checkLoginAllowed(db, key, now))) {
    return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
  }

  const [user] = await db.select().from(users).where(eq(users.email, email.trim().toLowerCase())).limit(1);
  // Always run one bcrypt compare so timing does not reveal whether the email exists.
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) {
    await recordFailedLogin(db, key, now);
    return invalid();
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(user.id), sessionCookieOptions());
  return res;
}
