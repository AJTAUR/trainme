// DEV/E2E ONLY. Loaded exclusively through a dynamic import() from client.ts when
// TRAINME_DB_DRIVER=pglite, so PGlite never enters the normal (Neon) code path.
import { PGlite, types } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";
import { applyMigrations } from "./testDb";

const passthrough = (v: string) => v;
// Same parsers drizzle's own pglite session uses: keep dates/intervals as strings.
const parsers = {
  [types.TIMESTAMP]: passthrough,
  [types.TIMESTAMPTZ]: passthrough,
  [types.INTERVAL]: passthrough,
  [types.DATE]: passthrough,
  1231: passthrough,
  1115: passthrough,
  1185: passthrough,
  1187: passthrough,
  1182: passthrough,
};

type Row = unknown[] | Record<string, unknown>;
export type PgliteExecutor = (sql: string, params: unknown[], method: "all" | "execute") => Promise<{ rows: Row[] }>;

const GLOBAL_KEY = Symbol.for("trainme.pglite.ready");
type Holder = { [GLOBAL_KEY]?: Map<string, Promise<PGlite>> };

/**
 * One file-backed PGlite per directory per process (kept on globalThis so Next dev
 * module re-instantiation cannot open the same directory twice), migrated once.
 */
function openOnce(dir: string): Promise<PGlite> {
  const holder = globalThis as unknown as Holder;
  const map = (holder[GLOBAL_KEY] ??= new Map());
  let ready = map.get(dir);
  if (!ready) {
    ready = (async () => {
      const client = new PGlite(dir);
      await client.waitReady;
      await applyMigrations(drizzle(client, { schema }));
      return client;
    })();
    ready.catch(() => map.delete(dir));
    map.set(dir, ready);
  }
  return ready;
}

export function createPgliteExecutor(dir: string): PgliteExecutor {
  return async (sql, params, method) => {
    const client = await openOnce(dir);
    const res = await client.query(sql, params, {
      rowMode: method === "all" ? "array" : "object",
      parsers,
    });
    return { rows: res.rows as Row[] };
  };
}
