// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "./testDb";
import { sessions, sessionExercises, sessionSets } from "./schema";
import type { Db } from "./client";

const SID = "11111111-1111-4111-8111-111111111111";
const EID = "22222222-2222-4222-8222-222222222222";
const SETID = "33333333-3333-4333-8333-333333333333";

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
}, 20000);

describe("schema", () => {
  it("round-trips a session, exercise and set", async () => {
    const startedAt = new Date("2026-12-09T10:00:00.000Z");
    const completedAt = new Date("2026-12-09T10:05:00.000Z");
    const session = {
      id: SID, status: "active" as const, startedAt, endedAt: null,
      pausedMs: 0, timezone: "America/New_York", receivedAt: null, updatedAt: startedAt,
    };
    const exercise = {
      id: EID, sessionId: SID, position: 0,
      snapshot: { name: "Bench Press", muscles: ["chest"], media: ["a.jpg"] },
      trackingType: "weighted_reps" as const, replacedFrom: null, updatedAt: startedAt,
    };
    const set = {
      id: SETID, sessionExerciseId: EID, setNumber: 1,
      targetReps: 8, targetWeight: 22.5, actualReps: 8, actualWeight: 22.5,
      unit: "kg" as const, durationSec: null, distance: null, completedAt,
      note: "easy", updatedAt: completedAt,
    };
    await db.insert(sessions).values(session);
    await db.insert(sessionExercises).values(exercise);
    await db.insert(sessionSets).values(set);

    expect((await db.select().from(sessions).where(eq(sessions.id, SID)))[0]).toEqual(session);
    expect((await db.select().from(sessionExercises))[0]).toEqual(exercise);
    expect((await db.select().from(sessionSets))[0]).toEqual(set);
  });

  it("upserts a session by id without duplicating", async () => {
    const t = new Date("2026-12-09T11:00:00.000Z");
    await db
      .insert(sessions)
      .values({ id: SID, status: "completed", startedAt: t, endedAt: t, pausedMs: 5, timezone: "UTC", updatedAt: t })
      .onConflictDoUpdate({
        target: sessions.id,
        set: { status: "completed", endedAt: t, pausedMs: 5, updatedAt: t },
      });
    const rows = await db.select().from(sessions).where(eq(sessions.id, SID));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("completed");
    expect(rows[0].pausedMs).toBe(5);
  });
});
