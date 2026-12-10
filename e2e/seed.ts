import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { importExercises } from "../scripts/import-exercises";
import * as schema from "../src/db/schema";
import { users } from "../src/db/schema";
import { hashPassword } from "../src/lib/auth";
import { applyMigrations } from "../src/db/testDb";
import { E2E_EMAIL, E2E_PASSWORD, FIXTURE_EXERCISES } from "./fixtures";

/**
 * Seeds the e2e database: the owner login (via the app's own hashPassword + schema) and a few
 * fixture exercises (via importExercises). Opens the PGlite directory, then closes it again so
 * the app server (which opens the same directory lazily on its first query) is the only user.
 */
export async function seedE2eDatabase(dir: string): Promise<void> {
  const client = new PGlite(dir);
  await client.waitReady;
  const db = drizzle(client, { schema });
  await applyMigrations(db);
  await db.insert(users).values({ email: E2E_EMAIL, passwordHash: await hashPassword(E2E_PASSWORD) }).onConflictDoNothing();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await importExercises(db as any, FIXTURE_EXERCISES, "e2e-fixture");
  await client.close();
}

// CLI entry (run through tsx by global-setup so scripts/import-exercises.ts, which uses
// import.meta, loads as ESM): `tsx e2e/seed.ts` with TRAINME_PGLITE_DIR set.
if (process.argv[1]?.endsWith("seed.ts")) {
  const dir = process.env.TRAINME_PGLITE_DIR;
  if (!dir) throw new Error("TRAINME_PGLITE_DIR is not set");
  seedE2eDatabase(dir).then(
    () => process.exit(0),
    (e) => { console.error(e); process.exit(1); },
  );
}
