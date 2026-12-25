import { is, sql } from "drizzle-orm";
import { PgTransaction } from "drizzle-orm/pg-core";
import type { Db } from "./client";

/** Databases whose driver has no transactions (neon-http, and the dev-only PGlite proxy). */
const noTransactions = new WeakSet<object>();

/** Marks a database made by such a driver; client.ts calls it where it creates one. */
export function withoutTransactions<T extends object>(db: T): T {
  noTransactions.add(db);
  return db;
}

/** Any constant works, as long as nothing else in this database uses it. */
const LOCK_KEY = 7246301;

/**
 * Runs `work` in one transaction that first takes the app's write lock: all of it is saved or none,
 * and two of these never overlap. The lock ends with the transaction, so it is safe behind a
 * transaction pooler. `work` must use the database it is given for EVERY query: the pool has one
 * connection, so another database handle would wait forever. Called with a transaction, `work` joins it.
 *
 * Without transaction support the statements run one by one, as they did before this existed.
 */
export async function withWriteLock<T>(db: Db, work: (tx: Db) => Promise<T>): Promise<T> {
  if (is(db, PgTransaction) || noTransactions.has(db)) return work(db);
  return db.transaction(async (tx) => {
    await tx.execute(sql.raw(`select pg_advisory_xact_lock(${LOCK_KEY})`));
    return work(tx as unknown as Db);
  });
}
