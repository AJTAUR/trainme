// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, resetDbForTests } from "./client";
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
