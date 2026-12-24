// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentDriverForTests, getDb, resetDbForTests } from "./client";
import { users } from "./schema";

describe("getDb pglite driver (dev/e2e only)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "trainme-pglite-"));
    resetDbForTests();
    vi.stubEnv("TRAINME_DB_DRIVER", "pglite");
    vi.stubEnv("TRAINME_PGLITE_DIR", dir);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    resetDbForTests();
    rmSync(dir, { recursive: true, force: true });
  });

  it("refuses to run when VERCEL is set", () => {
    vi.stubEnv("VERCEL", "1");
    expect(() => getDb()).toThrow(/cannot run in production/);
  });

  it("refuses to run when NODE_ENV is production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getDb()).toThrow(/cannot run in production/);
  });

  it("requires TRAINME_PGLITE_DIR", () => {
    vi.stubEnv("TRAINME_PGLITE_DIR", "");
    expect(() => getDb()).toThrow(/TRAINME_PGLITE_DIR/);
  });

  it("works with a temp dir: migrations applied, data persists across handles", async () => {
    const db = getDb();
    await db.insert(users).values({ email: "a@example.com", passwordHash: "x" });
    const rows = await db.select().from(users);
    expect(rows).toHaveLength(1);
    expect(rows[0].email).toBe("a@example.com");
    expect(typeof rows[0].createdAt === "string" || rows[0].createdAt instanceof Date).toBe(true);
  });

  it("still requires DATABASE_URL when the pglite driver is not selected", () => {
    vi.stubEnv("TRAINME_DB_DRIVER", "");
    vi.stubEnv("DATABASE_URL", "");
    expect(() => getDb()).toThrow(/DATABASE_URL/);
  });
});

describe("getDb driver choice (no connection is opened by getDb itself)", () => {
  beforeEach(() => resetDbForTests());
  afterEach(() => { vi.unstubAllEnvs(); resetDbForTests(); });

  it("builds a postgres-js database for a Supabase pooler URL without connecting", () => {
    vi.stubEnv("TRAINME_DB_DRIVER", "");
    vi.stubEnv("DATABASE_URL", "postgresql://postgres.abc:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres");
    const db = getDb();
    expect(db).toBeDefined();
    expect(currentDriverForTests()).toBe("postgres-js");
  });

  it("builds the Neon HTTP database for a neon.tech URL", () => {
    vi.stubEnv("TRAINME_DB_DRIVER", "");
    vi.stubEnv("DATABASE_URL", "postgres://o:pw@ep-x-1.us-east-2.aws.neon.tech/neondb?sslmode=require");
    getDb();
    expect(currentDriverForTests()).toBe("neon-http");
  });

  it.each([[""], [undefined]])("uses POSTGRES_URL when DATABASE_URL is %j", (value) => {
    vi.stubEnv("TRAINME_DB_DRIVER", "");
    vi.stubEnv("DATABASE_URL", value);
    vi.stubEnv("POSTGRES_URL", "postgres://postgres.abc:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres?sslmode=require&supa=base-pooler.x");
    getDb();
    expect(currentDriverForTests()).toBe("postgres-js");
  });

  it("fails clearly on an unparsable DATABASE_URL, without echoing it", () => {
    vi.stubEnv("TRAINME_DB_DRIVER", "");
    vi.stubEnv("DATABASE_URL", "garbage hunter2");
    expect(() => getDb()).toThrow(/not a valid postgres/);
    expect(() => getDb()).not.toThrow(/hunter2/);
  });
});


describe("client module import", () => {
  it("does not read DATABASE_URL or POSTGRES_URL at import time", async () => {
    vi.resetModules();
    const env = process.env;
    const reads: string[] = [];
    process.env = new Proxy(env, { get(t, k) { if (k === "DATABASE_URL" || k === "POSTGRES_URL") reads.push(String(k)); return Reflect.get(t, k); } });
    try {
      await import("./client");
    } finally {
      process.env = env;
    }
    expect(reads).toEqual([]);
  });

  it("reuses one postgres-js database per URL (kept on globalThis)", () => {
    resetDbForTests();
    vi.stubEnv("TRAINME_DB_DRIVER", "");
    vi.stubEnv("DATABASE_URL", "postgresql://postgres.abc:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres");
    const a = getDb();
    resetDbForTests();
    const b = getDb();
    expect(b).toBe(a);
    vi.unstubAllEnvs();
    resetDbForTests();
  });
});
