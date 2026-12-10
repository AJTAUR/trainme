import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema";
import type { Db } from "./client";

type PgliteDb = ReturnType<typeof drizzle<typeof schema>>;

/** Applies the generated drizzle migrations (from ./drizzle) to a PGlite-backed database. */
export async function applyMigrations(db: PgliteDb): Promise<void> {
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
}

/** Fresh in-memory Postgres (PGlite) with the generated migrations applied. */
export async function createTestDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await applyMigrations(db);
  return db as unknown as Db;
}
