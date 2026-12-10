import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzleProxy } from "drizzle-orm/pg-proxy";
import type { PgDatabase } from "drizzle-orm/pg-core";
import * as schema from "./schema";

// Shared base type: satisfied by both the Neon driver and PGlite (tests).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, typeof schema>;

let cached: Db | undefined;

/**
 * DEV/E2E ONLY: a file-backed PGlite (see TRAINME_DB_DRIVER=pglite). The PGlite module is
 * pulled in by a dynamic import on first query, so it is never loaded in the Neon path.
 * Refuses to run on Vercel or when NODE_ENV is "production".
 */
function createPgliteDb(): Db {
  if (process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error("TRAINME_DB_DRIVER=pglite is for local development and tests only; it cannot run in production.");
  }
  const dir = process.env.TRAINME_PGLITE_DIR;
  if (!dir) throw new Error("TRAINME_PGLITE_DIR is required when TRAINME_DB_DRIVER=pglite");
  let executor: Promise<import("./pgliteDriver").PgliteExecutor> | undefined;
  const run = async (sql: string, params: unknown[], method: "all" | "execute") => {
    executor ??= import("./pgliteDriver").then((m) => m.createPgliteExecutor(dir));
    return (await executor)(sql, params, method);
  };
  return drizzleProxy(run, { schema }) as unknown as Db;
}

/** Lazily connects using DATABASE_URL (never read at import time). */
export function getDb(): Db {
  if (cached) return cached;
  if (process.env.TRAINME_DB_DRIVER === "pglite") {
    cached = createPgliteDb();
    return cached;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  cached = drizzle(neon(url), { schema }) as unknown as Db;
  return cached;
}

/** Test hook: forget the cached connection so env changes take effect. */
export function resetDbForTests(): void {
  cached = undefined;
}
