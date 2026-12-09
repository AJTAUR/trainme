// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { sessionExercises, sessionSets, sessions } from "@/db/schema";
import { applySync } from "./applySync";
import { SyncValidationError } from "./validate";
import type { SessionExerciseRow, SessionRow, SessionSetRow, SyncBatch } from "./types";

const SID = "11111111-1111-4111-8111-111111111111";
const EID = "22222222-2222-4222-8222-222222222222";
const SETID = "33333333-3333-4333-8333-333333333333";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";

const session = (o: Partial<SessionRow> = {}): SessionRow => ({
  id: SID, status: "active", startedAt: "2026-12-01T07:00:00.000Z", endedAt: null,
  pausedMs: 0, timezone: "America/New_York", updatedAt: "2026-12-01T07:00:00.000Z", ...o,
});
const exercise = (o: Partial<SessionExerciseRow> = {}): SessionExerciseRow => ({
  id: EID, sessionId: SID, position: 0, snapshot: { name: "Squat", muscles: ["quads"], media: [] },
  trackingType: "weighted_reps", replacedFrom: null, updatedAt: "2026-12-01T07:00:00.000Z", ...o,
});
const set = (o: Partial<SessionSetRow> = {}): SessionSetRow => ({
  id: SETID, sessionExerciseId: EID, setNumber: 1, targetReps: 5, targetWeight: 100,
  actualReps: 5, actualWeight: 100, unit: "lb", durationSec: null, distance: null,
  completedAt: "2026-12-01T07:05:00.000Z", note: null, updatedAt: "2026-12-01T07:05:00.000Z", ...o,
});
const batch = (o: Partial<SyncBatch> = {}): SyncBatch => ({
  sessions: [session()], sessionExercises: [exercise()], sets: [set()], ...o,
});

let db: Db;
beforeEach(async () => { db = await createTestDb(); });

describe("applySync", () => {
  it("applying the same set twice leaves ONE row", async () => {
    const t = new Date("2026-12-01T08:00:00.000Z");
    await applySync(db, batch(), t);
    await applySync(db, batch(), t);
    expect(await db.select().from(sessions)).toHaveLength(1);
    expect(await db.select().from(sessionExercises)).toHaveLength(1);
    const rows = await db.select().from(sessionSets);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: SETID, actualReps: 5, actualWeight: 100, unit: "lb" });
  });

  it("an older updatedAt does not overwrite a newer row; a newer one does", async () => {
    const t = new Date();
    await applySync(db, batch({ sets: [set({ actualReps: 8, updatedAt: "2026-12-01T07:10:00.000Z" })] }), t);
    await applySync(db, batch({ sets: [set({ actualReps: 3, updatedAt: "2026-12-01T07:06:00.000Z" })] }), t);
    expect((await db.select().from(sessionSets))[0].actualReps).toBe(8);
    // equal updatedAt is also a no-op
    await applySync(db, batch({ sets: [set({ actualReps: 4, updatedAt: "2026-12-01T07:10:00.000Z" })] }), t);
    expect((await db.select().from(sessionSets))[0].actualReps).toBe(8);
    await applySync(db, batch({ sets: [set({ actualReps: 10, updatedAt: "2026-12-01T07:11:00.000Z" })] }), t);
    const [row] = await db.select().from(sessionSets);
    expect(row.actualReps).toBe(10);
    expect(row.updatedAt.toISOString()).toBe("2026-12-01T07:11:00.000Z");
  });

  it("older session update does not overwrite a newer session", async () => {
    const t = new Date();
    await applySync(db, batch({ sessions: [session({ status: "completed", updatedAt: "2026-12-01T09:00:00.000Z" })] }), t);
    await applySync(db, batch({ sessions: [session({ status: "active", updatedAt: "2026-12-01T08:00:00.000Z" })] }), t);
    expect((await db.select().from(sessions))[0].status).toBe("completed");
  });

  it("preserves client timestamps and timezone; receivedAt is server time and unchanged on re-sync", async () => {
    const first = new Date("2026-12-02T10:00:00.000Z");
    await applySync(db, batch(), first);
    const second = new Date("2026-12-03T10:00:00.000Z");
    await applySync(db, batch({
      sessions: [session({ status: "completed", endedAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z" })],
    }), second);
    const [s] = await db.select().from(sessions);
    expect(s.startedAt.toISOString()).toBe("2026-12-01T07:00:00.000Z");
    expect(s.endedAt?.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(s.status).toBe("completed");
    expect(s.timezone).toBe("America/New_York");
    expect(s.receivedAt?.toISOString()).toBe(first.toISOString());
    const [st] = await db.select().from(sessionSets);
    expect(st.completedAt?.toISOString()).toBe("2026-12-01T07:05:00.000Z");
  });

  it("a set whose parent exercise is unknown is rejected with SyncValidationError and nothing is written", async () => {
    const p = applySync(db, { sessions: [], sessionExercises: [], sets: [set({ sessionExerciseId: UNKNOWN })] }, new Date());
    await expect(p).rejects.toBeInstanceOf(SyncValidationError);
    expect(await db.select().from(sessionSets)).toHaveLength(0);
  });

  it("an exercise whose parent session is unknown is rejected", async () => {
    await expect(
      applySync(db, { sessions: [], sessionExercises: [exercise({ sessionId: UNKNOWN })], sets: [] }, new Date()),
    ).rejects.toBeInstanceOf(SyncValidationError);
    expect(await db.select().from(sessionExercises)).toHaveLength(0);
  });

  it("children may reference parents already in the DB from an earlier sync", async () => {
    await applySync(db, batch({ sets: [] }), new Date());
    await applySync(db, { sessions: [], sessionExercises: [], sets: [set()] }, new Date());
    expect(await db.select().from(sessionSets)).toHaveLength(1);
  });

  it("a swap (replacedFrom change with newer updatedAt) applies", async () => {
    await applySync(db, batch(), new Date());
    await applySync(db, batch({
      sessionExercises: [exercise({
        snapshot: { name: "Front Squat", muscles: ["quads"], media: [] },
        replacedFrom: "squat", updatedAt: "2026-12-01T07:20:00.000Z",
      })],
      sets: [],
    }), new Date());
    const [e] = await db.select().from(sessionExercises).where(eq(sessionExercises.id, EID));
    expect(e.replacedFrom).toBe("squat");
    expect(e.snapshot.name).toBe("Front Squat");
    expect(e.updatedAt.toISOString()).toBe("2026-12-01T07:20:00.000Z");
    expect(await db.select().from(sessionSets)).toHaveLength(1);
  });

  it("duplicate ids inside one batch keep the newest and do not error", async () => {
    await applySync(db, batch({
      sets: [set({ actualReps: 6, updatedAt: "2026-12-01T07:07:00.000Z" }), set({ actualReps: 2 })],
    }), new Date());
    const rows = await db.select().from(sessionSets);
    expect(rows).toHaveLength(1);
    expect(rows[0].actualReps).toBe(6);
  });

  it("an empty batch is a no-op", async () => {
    await applySync(db, { sessions: [], sessionExercises: [], sets: [] }, new Date());
    expect(await db.select().from(sessions)).toHaveLength(0);
  });
});
