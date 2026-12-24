import path from "node:path";
import { sql } from "drizzle-orm";
import { activeDriver, getDb, type Db } from "@/db/client";
import { readLockSha } from "@/lib/exerciseImport";
import type { SetupDeps } from "./handlers";

/** The generated migrations (traced into the /api/setup functions by next.config.ts). */
export const migrationsFolder = () => path.join(process.cwd(), "drizzle");

/**
 * Drizzle's migrator for the driver getDb() chose. Idempotent: applied migrations are recorded in
 * drizzle.__drizzle_migrations (the same table `npm run db:migrate` uses, so both can be mixed).
 * - postgres-js (Supabase): pending migrations run in one transaction.
 * - neon-http: statements run one by one (no transactions over HTTP).
 * - pglite (local dev/e2e only): that driver migrates when it opens; a trivial query opens it.
 */
export async function migrateActiveDb(db: Db): Promise<void> {
  const config = { migrationsFolder: migrationsFolder() };
  const driver = activeDriver();
  if (driver === "postgres-js") {
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(db as unknown as Parameters<typeof migrate>[0], config);
  } else if (driver === "neon-http") {
    const { migrate } = await import("drizzle-orm/neon-http/migrator");
    await migrate(db as unknown as Parameters<typeof migrate>[0], config);
  } else {
    await db.execute(sql`select 1`);
  }
}

export function realSetupDeps(): SetupDeps {
  return {
    getDb,
    env: {
      DATABASE_URL: process.env.DATABASE_URL,
      POSTGRES_URL: process.env.POSTGRES_URL,
      SESSION_SECRET: process.env.SESSION_SECRET,
      SETUP_TOKEN: process.env.SETUP_TOKEN,
      OWNER_EMAIL: process.env.OWNER_EMAIL,
    },
    driver: activeDriver,
    migrate: migrateActiveDb,
    fetch: (url) => fetch(url, { cache: "no-store" }),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
    lockSha: () => readLockSha(),
    migrationsFolder: migrationsFolder(),
  };
}
