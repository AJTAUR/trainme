import { eq } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { users } from "../src/db/schema";
import { hashPassword } from "../src/lib/auth";

// LOCAL DEVELOPMENT ONLY. Writes a login into the throwaway PGlite database; it can never touch
// a real (Neon) database because it refuses to run unless TRAINME_DB_DRIVER=pglite, and getDb()
// itself refuses the pglite driver on Vercel or when NODE_ENV=production.
async function main() {
  if (process.env.VERCEL || process.env.NODE_ENV === "production") throw new Error("seed:dev-user must not run in production.");
  if (process.env.TRAINME_DB_DRIVER !== "pglite") {
    throw new Error("Set TRAINME_DB_DRIVER=pglite and TRAINME_PGLITE_DIR=<folder> first (local dev database only).");
  }
  const password = process.env.DEV_SEED_PASSWORD ?? "";
  if (password.length < 10) throw new Error("Set DEV_SEED_PASSWORD to a throwaway password of at least 10 characters.");
  const email = (process.env.OWNER_EMAIL || "dev@example.com").trim().toLowerCase();

  const db = getDb();
  const passwordHash = await hashPassword(password);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) await db.update(users).set({ passwordHash }).where(eq(users.id, existing.id));
  else await db.insert(users).values({ email, passwordHash });
  console.log(`Local dev user ready: ${email}`);
}

main().then(
  () => process.exit(0),
  (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); },
);
