// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { scheduleVersions, sessionExercises, sessionSets, sessions } from "@/db/schema";
import { deleteSession, getMonthCalendar, getSessionDetail, getStreak, listSessions } from "./sessionsApi";

let db: Db;
const ctx = { timezone: "UTC", today: "2026-12-10" };
let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

async function mkSession(over: Partial<typeof sessions.$inferInsert> & { startedAt: Date }) {
  const id = uid();
  await db.insert(sessions).values({ id, status: "completed", timezone: "UTC", endedAt: new Date(over.startedAt.getTime() + 3_600_000), ...over });
  return id;
}
async function mkExercise(sessionId: string, position: number, name: string, exerciseId: string, replacedFrom: string | null, done: number, total = done) {
  const id = uid();
  await db.insert(sessionExercises).values({
    id, sessionId, position, trackingType: "weighted_reps", replacedFrom,
    snapshot: { name, muscles: [], media: [], exerciseId },
  });
  for (let i = 1; i <= total; i++) {
    await db.insert(sessionSets).values({
      id: uid(), sessionExerciseId: id, setNumber: i, actualReps: 5, actualWeight: 100, unit: "kg",
      completedAt: i <= done ? new Date("2026-12-08T10:00:00Z") : null,
    });
  }
  return id;
}

beforeEach(async () => {
  n = 0;
  db = await createTestDb();
  await db.insert(scheduleVersions).values({ effectiveFrom: "2026-12-07", weekdays: [0, 1, 2, 3, 4, 5, 6] });
});

describe("getStreak", () => {
  it("deleting a completed session lowers total and recomputes current", async () => {
    const a = await mkSession({ startedAt: new Date("2026-12-07T10:00:00Z") });
    await mkSession({ startedAt: new Date("2026-12-08T10:00:00Z") });
    await mkSession({ startedAt: new Date("2026-12-09T10:00:00Z") });
    expect(await getStreak(db, ctx)).toMatchObject({ total: 3, current: 3 });
    expect(await deleteSession(db, a)).toBe(true);
    expect(await getStreak(db, ctx)).toMatchObject({ total: 2, current: 2, longest: 2 });
    // Dec 7 is now a miss; streak recomputed from Dec 8
    expect((await getStreak(db, ctx)).daysSinceLastMiss).toBe(3);
  });

  it("abandoned, active and paused sessions never count", async () => {
    await mkSession({ startedAt: new Date("2026-12-08T10:00:00Z"), status: "abandoned" });
    await mkSession({ startedAt: new Date("2026-12-09T10:00:00Z"), status: "active", endedAt: null });
    await mkSession({ startedAt: new Date("2026-12-09T11:00:00Z"), status: "paused", endedAt: null });
    expect(await getStreak(db, ctx)).toMatchObject({ total: 0, current: 0 });
  });
});

describe("listSessions", () => {
  it("is newest first with durationMs excluding pausedMs, setCount, names, abandoned included", async () => {
    const a = await mkSession({ startedAt: new Date("2026-12-08T10:00:00Z"), pausedMs: 600_000 });
    const b = await mkSession({ startedAt: new Date("2026-12-09T10:00:00Z"), status: "abandoned" });
    await mkExercise(a, 0, "Squat", "squat", null, 2, 3);
    await mkExercise(a, 1, "Bench", "bench", null, 1);
    const list = await listSessions(db, { limit: 10, offset: 0 });
    expect(list.map((s) => s.id)).toEqual([b, a]);
    expect(list[0].status).toBe("abandoned");
    const row = list[1];
    expect(row.durationMs).toBe(3_600_000 - 600_000);
    expect(row.setCount).toBe(3);
    expect(row.exerciseNames).toEqual(["Squat", "Bench"]);
    expect(row.startedAt).toBe("2026-12-08T10:00:00.000Z");
  });

  it("paginates", async () => {
    for (let d = 1; d <= 3; d++) await mkSession({ startedAt: new Date(`2026-12-0${d}T10:00:00Z`) });
    const page = await listSessions(db, { limit: 1, offset: 1 });
    expect(page.map((s) => s.startedAt)).toEqual(["2026-12-02T10:00:00.000Z"]);
  });
});

describe("getSessionDetail", () => {
  it("orders a swapped pair original then replacement and labels the swapped-out one", async () => {
    const s = await mkSession({ startedAt: new Date("2026-12-08T10:00:00Z") });
    // insert replacement first to prove ordering does not depend on insertion order
    await mkExercise(s, 0, "Dumbbell Press", "db-press", "bench", 1, 2);
    await mkExercise(s, 0, "Bench Press", "bench", null, 2, 3);
    await mkExercise(s, 1, "Row", "row", null, 1);
    const d = await getSessionDetail(db, s);
    expect(d!.exercises.map((e) => e.name)).toEqual(["Bench Press", "Dumbbell Press", "Row"]);
    expect(d!.exercises[0].label).toBe("Bench Press — 2 sets done");
    expect(d!.exercises[0].swappedOut).toBe(true);
    expect(d!.exercises[1].label).toBe("Dumbbell Press");
    expect(d!.exercises[0].sets).toHaveLength(2); // only completed sets
    expect(d!.exercises[0].sets[0]).toMatchObject({ actualWeight: 100, unit: "kg", actualReps: 5 });
  });

  it("returns null for unknown or malformed ids", async () => {
    expect(await getSessionDetail(db, "nope")).toBeNull();
    expect(await getSessionDetail(db, uid())).toBeNull();
  });
});

describe("deleteSession", () => {
  it("cascades exercises and sets; false when missing", async () => {
    const s = await mkSession({ startedAt: new Date("2026-12-08T10:00:00Z") });
    await mkExercise(s, 0, "Squat", "squat", null, 2);
    expect(await deleteSession(db, s)).toBe(true);
    expect(await db.select().from(sessionExercises)).toHaveLength(0);
    expect(await db.select().from(sessionSets)).toHaveLength(0);
    expect(await deleteSession(db, s)).toBe(false);
    expect(await deleteSession(db, "bad")).toBe(false);
  });
});

describe("getMonthCalendar", () => {
  it("returns completed and abandoned local dates for the month only, using the stored timezone", async () => {
    await mkSession({ startedAt: new Date("2026-12-05T10:00:00Z") });
    await mkSession({ startedAt: new Date("2026-12-06T10:00:00Z"), status: "abandoned" });
    await mkSession({ startedAt: new Date("2026-11-20T10:00:00Z") });
    await mkSession({ startedAt: new Date("2026-12-01T03:00:00Z"), timezone: "America/New_York" }); // Nov 30 local
    await mkSession({ startedAt: new Date("2026-12-31T23:30:00Z"), timezone: "Asia/Tokyo" }); // Jan 1 local
    await mkSession({ startedAt: new Date("2026-12-07T10:00:00Z"), status: "active", endedAt: null });
    expect(await getMonthCalendar(db, "2026-12")).toEqual({ completed: ["2026-12-05"], abandoned: ["2026-12-06"] });
    expect((await getMonthCalendar(db, "2026-11")).completed).toEqual(["2026-11-20", "2026-11-30"]);
    expect((await getMonthCalendar(db, "2027-01")).completed).toEqual(["2027-01-01"]);
    await expect(getMonthCalendar(db, "2026-13")).rejects.toThrow();
  });
});
