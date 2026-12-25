import { readFileSync } from "node:fs";
import path from "node:path";
import { count, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { exerciseBank, users } from "@/db/schema";

export type SetupProgress = { migrated: boolean; exercises: number; hasOwner: boolean };

type Journal = { entries: { when: number; tag: string }[] };

function journalEntries(migrationsFolder: string): Journal["entries"] {
  return (JSON.parse(readFileSync(path.join(migrationsFolder, "meta", "_journal.json"), "utf8")) as Journal).entries;
}

/** neon-http and PGlite answer execute() with {rows}; postgres-js with the rows array itself. */
export function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : (res as { rows?: T[] }).rows ?? []) as T[];
}

async function regclass(db: Db, name: string): Promise<boolean> {
  const [row] = rowsOf<{ t: string | null }>(await db.execute(sql`select to_regclass(${name})::text as t`));
  return !!row?.t;
}

/**
 * Names of the generated migrations this database does not have yet, oldest first. Drizzle records
 * a migration's journal timestamp as created_at and applies every newer one; this is the same rule.
 */
export async function pendingMigrations(db: Db, migrationsFolder: string): Promise<string[]> {
  let last = 0;
  if (await regclass(db, "drizzle.__drizzle_migrations")) {
    const [row] = rowsOf<{ m: string | number | null }>(
      await db.execute(sql`select max(created_at) as m from drizzle.__drizzle_migrations`),
    );
    last = Number(row?.m ?? 0);
  }
  return journalEntries(migrationsFolder).filter((e) => e.when > last).map((e) => e.tag);
}

/**
 * Where setup stands. "migrated" means every migration in ./drizzle is applied (the same
 * drizzle.__drizzle_migrations table `npm run db:migrate` writes), so a newer deploy with a new
 * migration shows "Create tables" again.
 */
export async function getSetupProgress(db: Db, migrationsFolder: string): Promise<SetupProgress> {
  const migrated = (await pendingMigrations(db, migrationsFolder)).length === 0;
  if (!(await regclass(db, "public.users"))) return { migrated, exercises: 0, hasOwner: false };
  const [{ n: owners }] = await db.select({ n: count() }).from(users);
  const exercises = (await regclass(db, "public.exercise_bank"))
    ? Number((await db.select({ n: count() }).from(exerciseBank))[0].n)
    : 0;
  return { migrated, exercises, hasOwner: Number(owners) > 0 };
}
