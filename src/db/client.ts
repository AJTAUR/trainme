import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { drizzle as drizzleProxy } from "drizzle-orm/pg-proxy";
import type { PgDatabase } from "drizzle-orm/pg-core";
import postgres from "postgres";
import * as schema from "./schema";
import { withoutTransactions } from "./writeLock";
import { chooseDriver, cleanPostgresUrl, getDatabaseUrl, postgresOptions, type DriverName } from "./driver";

// Shared base type: satisfied by the Neon, postgres-js (Supabase) and PGlite drivers.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, typeof schema>;

let cached: Db | undefined;
let cachedDriver: DriverName | undefined;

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
  return withoutTransactions(drizzleProxy(run, { schema })) as unknown as Db;
}

/**
 * postgres-js for Supabase (transaction pooler) or any other standard Postgres. Creating the client
 * opens no connection (that happens on the first query). One client per URL is kept on globalThis
 * so Next dev hot reloads and warm serverless instances reuse it instead of opening more.
 */
const PG_GLOBAL_KEY = Symbol.for("trainme.postgres.clients");
type PgEntry = { db: Db; end: () => Promise<void> };
type PgHolder = { [PG_GLOBAL_KEY]?: Map<string, PgEntry> };

function pgClients(): Map<string, PgEntry> {
  const holder = globalThis as unknown as PgHolder;
  return (holder[PG_GLOBAL_KEY] ??= new Map());
}

function createPostgresJsDb(rawUrl: string): Db {
  const url = cleanPostgresUrl(rawUrl);
  const map = pgClients();
  let entry = map.get(url);
  if (!entry) {
    const client = postgres(url, postgresOptions(url));
    entry = { db: drizzlePostgres(client, { schema }) as unknown as Db, end: () => client.end({ timeout: 5 }) };
    map.set(url, entry);
  }
  return entry.db;
}

/**
 * Lazily builds the database for getDatabaseUrl() (never read at import time, never at build time).
 * Which driver: see chooseDriver in ./driver. Building it does not open a connection.
 */
export function getDb(): Db {
  if (cached) return cached;
  const url = getDatabaseUrl();
  const driver = chooseDriver({ TRAINME_DB_DRIVER: process.env.TRAINME_DB_DRIVER, DATABASE_URL: url });
  if (driver === "pglite") {
    cached = createPgliteDb();
  } else if (driver === "neon-http") {
    cached = withoutTransactions(drizzle(neon(url!), { schema })) as unknown as Db;
  } else {
    cached = createPostgresJsDb(url!);
  }
  cachedDriver = driver;
  return cached;
}

/** Which driver getDb() uses (setup migrations pick the matching migrator). Calls getDb(). */
export function activeDriver(): DriverName {
  getDb();
  return cachedDriver!;
}

/** Scripts: close postgres-js connections so the process can exit (no-op for other drivers). */
export async function closeDb(): Promise<void> {
  const map = pgClients();
  for (const entry of map.values()) await entry.end();
  map.clear();
  cached = undefined;
  cachedDriver = undefined;
}

/** Test hook: which driver the cached database uses. */
export function currentDriverForTests(): DriverName | undefined {
  return cachedDriver;
}

/** Test hook: forget the cached connection so env changes take effect. */
export function resetDbForTests(): void {
  cached = undefined;
  cachedDriver = undefined;
}
