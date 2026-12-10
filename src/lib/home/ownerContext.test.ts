// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { settings, users } from "@/db/schema";
import { getOwnerContext } from "./ownerContext";

let db: Db;
const now = new Date("2026-12-10T03:30:00Z"); // Dec 9 in New York, Dec 10 in UTC
beforeEach(async () => {
  db = await createTestDb();
  await db.insert(users).values({ email: "o@x.com", passwordHash: "x" });
});

describe("getOwnerContext", () => {
  it("uses settings.timezone when a settings row exists, ignoring the client tz", async () => {
    const [u] = await db.select().from(users);
    await db.insert(settings).values({ userId: u.id, timezone: "America/New_York" });
    expect(await getOwnerContext(db, "Asia/Tokyo", now)).toEqual({ timezone: "America/New_York", today: "2026-12-09" });
  });

  it("accepts the client tz only when no settings row exists and stores it", async () => {
    const ctx = await getOwnerContext(db, "Asia/Tokyo", now);
    expect(ctx).toEqual({ timezone: "Asia/Tokyo", today: "2026-12-10" });
    const rows = await db.select().from(settings);
    expect(rows.map((r) => r.timezone)).toEqual(["Asia/Tokyo"]);
    // a later, different client tz no longer wins
    expect((await getOwnerContext(db, "America/New_York", now)).timezone).toBe("Asia/Tokyo");
  });

  it("rejects an invalid client tz and falls back to UTC without storing it", async () => {
    const ctx = await getOwnerContext(db, "Not/AZone", now);
    expect(ctx).toEqual({ timezone: "UTC", today: "2026-12-10" });
    expect(await db.select().from(settings)).toHaveLength(0);
  });

  it("uses UTC when no client tz and no settings", async () => {
    expect((await getOwnerContext(db, undefined, now)).timezone).toBe("UTC");
  });
});
