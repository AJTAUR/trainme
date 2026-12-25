// @vitest-environment node
import { drizzle } from "drizzle-orm/pglite";
import type { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { exerciseBank } from "./schema";
import * as schema from "./schema";
import { createTestDb } from "./testDb";
import { withWriteLock, withoutTransactions } from "./writeLock";

let db: Db;
let log: string[];
beforeEach(async () => {
  const { $client } = (await createTestDb()) as unknown as { $client: PGlite };
  log = [];
  db = drizzle($client, { schema, logger: { logQuery: (q) => { log.push(q); } } }) as unknown as Db;
});
const add = (d: Db, id: string) => d.insert(exerciseBank).values({ id, name: id });

describe("withWriteLock", () => {
  it("takes the transaction-scoped lock before anything else and returns the result", async () => {
    expect(await withWriteLock(db, async (tx) => { await add(tx, "a"); return 7; })).toBe(7);
    expect(log.filter((q) => !/^(begin|commit)/i.test(q))[0]).toMatch(/^select pg_advisory_xact_lock\(\d+\)$/);
    expect(await db.select().from(exerciseBank)).toHaveLength(1);
  });

  it("an error undoes every write", async () => {
    await expect(withWriteLock(db, async (tx) => { await add(tx, "a"); throw new Error("halfway"); })).rejects.toThrow("halfway");
    expect(await db.select().from(exerciseBank)).toEqual([]);
  });

  it("inside a locked transaction the same transaction goes on", async () => {
    await expect(withWriteLock(db, async (tx) => {
      await withWriteLock(tx, async (inner) => { expect(inner).toBe(tx); await add(inner, "a"); });
      throw new Error("later");
    })).rejects.toThrow("later");
    expect(await db.select().from(exerciseBank)).toEqual([]);
  });

  it("a driver without transactions runs the statements directly", async () => {
    withoutTransactions(db);
    await withWriteLock(db, async (d) => { expect(d).toBe(db); await add(d, "a"); });
    expect(log.some((q) => q.includes("advisory"))).toBe(false);
  });
});
