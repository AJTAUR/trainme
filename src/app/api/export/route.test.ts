// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { settings, users } from "@/db/schema";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { GET } from "./route";

beforeEach(async () => {
  db = await createTestDb();
  const [u] = await db.insert(users).values({ email: "o@x.com", passwordHash: "x" }).returning();
  await db.insert(settings).values({ userId: u.id, timezone: "UTC" });
});

describe("GET /api/export", () => {
  it("returns an attachment named for the owner's today, with version and exportedAt", async () => {
    const res = await GET(new Request("http://x/api/export"));
    expect(res.status).toBe(200);
    const today = new Date().toISOString().slice(0, 10);
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="trainme-export-${today}.json"`);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json();
    expect(body.version).toBe(1);
    expect(typeof body.exportedAt).toBe("string");
    expect(body.sessions).toEqual([]);
  });
});
