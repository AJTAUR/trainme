import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema";
import type { Db } from "./client";

type PgliteDb = ReturnType<typeof drizzle<typeof schema>>;

const MIGRATIONS = () => path.resolve(process.cwd(), "drizzle");

/** Applies the generated drizzle migrations (from ./drizzle) to a PGlite-backed database. */
export async function applyMigrations(db: PgliteDb, migrationsFolder: string = MIGRATIONS()): Promise<void> {
  await migrate(db, { migrationsFolder });
}

/** Fresh in-memory Postgres (PGlite) with the generated migrations applied. */
export async function createTestDb(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await applyMigrations(db);
  return db as unknown as Db;
}

/** The last migration before sectioned workouts: what the live database has until "Update now". */
export const BEFORE_SECTIONS = "0005_single_owner";

/** A copy of ./drizzle whose journal stops at `lastTag`, as an older release shipped it. */
function migrationsFolderUpTo(lastTag: string): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "trainme-migrations-"));
  cpSync(MIGRATIONS(), dir, { recursive: true });
  const file = path.join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(file, "utf8")) as { entries: { tag: string }[] };
  const last = journal.entries.findIndex((e) => e.tag === lastTag);
  if (last < 0) throw new Error(`No migration ${lastTag}`);
  writeFileSync(file, JSON.stringify({ ...journal, entries: journal.entries.slice(0, last + 1) }));
  return dir;
}

/** A database at an older migration level: the new code running before the update was applied. */
export async function createOldTestDb(lastTag: string = BEFORE_SECTIONS): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await applyMigrations(db, migrationsFolderUpTo(lastTag));
  return db as unknown as Db;
}

/** Brings a createOldTestDb() database up to date (what the update endpoint does in production). */
export async function migrateTestDb(db: Db): Promise<void> {
  await applyMigrations(db as unknown as PgliteDb);
}
