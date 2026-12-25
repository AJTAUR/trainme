// @vitest-environment node
import path from "node:path";
import { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { createOldTestDb, createTestDb, migrateTestDb } from "@/db/testDb";
import { SESSION_COOKIE, createSessionToken } from "@/lib/session";
import { listTemplates } from "@/lib/templates";
import { createDatabaseUpdateHandlers, type DatabaseUpdateDeps } from "./databaseUpdate";

let db: Db;
let token: string;
const migrate = vi.fn(migrateTestDb);
const deps = (over: Partial<DatabaseUpdateDeps> = {}): DatabaseUpdateDeps => ({
  getDb: () => db, migrate, migrationsFolder: path.resolve(process.cwd(), "drizzle"), ...over,
});
const req = (cookie: string | null = token) =>
  new NextRequest("https://app.example/api/account/migrate", { headers: cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {} });

async function useDb(next: Db) {
  db = next;
  const [u] = await db.insert(users).values({ email: "o@example.com", passwordHash: "x" }).returning();
  token = await createSessionToken(u.id);
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  migrate.mockClear();
  await useDb(await createOldTestDb());
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("database update from inside the app", () => {
  it("reports the pending migration, applies it once, then is up to date", async () => {
    const h = createDatabaseUpdateHandlers(deps());
    expect(await (await h.status(req())).json()).toEqual({ upToDate: false, pending: ["0006_sectioned_workouts"] });
    const res = await h.run(req());
    expect([res.status, await res.json()]).toEqual([200, { upToDate: true, applied: ["0006_sectioned_workouts"] }]);
    expect(await listTemplates(db)).toEqual([]); // the new columns exist
    expect(await (await h.status(req())).json()).toEqual({ upToDate: true, pending: [] });
    expect(await (await h.run(req())).json()).toEqual({ upToDate: true, applied: [] });
    expect(migrate).toHaveBeenCalledTimes(1);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("needs a session (401) that belongs to the owner (403), and touches nothing otherwise", async () => {
    const getDb = vi.fn(() => db);
    const h = createDatabaseUpdateHandlers(deps({ getDb }));
    for (const call of [h.status, h.run]) {
      expect((await call(req(null))).status).toBe(401);
      expect((await call(req("garbage"))).status).toBe(401);
      expect(getDb).not.toHaveBeenCalled();
    }
    const stranger = await createSessionToken("cccccccc-cccc-4ccc-8ccc-cccccccccccc");
    expect((await h.status(req(stranger))).status).toBe(403);
    expect((await h.run(req(stranger))).status).toBe(403);
    expect(migrate).not.toHaveBeenCalled();
  });

  it("two updates at once: the one that loses the race still ends up to date", async () => {
    const h = createDatabaseUpdateHandlers(deps({
      migrate: async (d) => { await migrateTestDb(d); throw Object.assign(new Error("column exists"), { code: "42701" }); },
    }));
    const res = await h.run(req());
    expect([res.status, await res.json()]).toEqual([200, { upToDate: true, applied: [] }]);
  });

  it("a failed update is a 502 without driver details, leaves the database as it was, and can be retried", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = createDatabaseUpdateHandlers(deps({ migrate: async () => { throw Object.assign(new Error("secret-detail"), { code: "57014" }); } }));
    const res = await failing.run(req());
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("secret-detail");
    expect(JSON.stringify(log.mock.calls)).toContain("57014");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-detail");
    expect((await createDatabaseUpdateHandlers(deps()).run(req())).status).toBe(200);
  });

  it("a rollback to an older app version on a newer database counts as up to date", async () => {
    await useDb(await createTestDb());
    await db.execute(sql.raw("insert into drizzle.__drizzle_migrations (hash, created_at) values ('future', 9999999999999)"));
    expect(await (await createDatabaseUpdateHandlers(deps()).status(req())).json()).toEqual({ upToDate: true, pending: [] });
  });
});
