// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import type { SessionStatus } from "@/db/schema";
import { applySync } from "@/lib/sync/applySync";
import { lastSets } from "@/lib/workout/lastSets";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { GET } from "./route";

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

/** Inserts a session with one exercise and the given sets (weight, reps, completed?). */
async function seed(opts: {
  status: SessionStatus; startedAt: string; exerciseId?: string; name?: string;
  sets: { w: number | null; r: number | null; done?: boolean; unit?: "lb" | "kg"; dur?: number }[];
}) {
  const sid = uuid();
  const eid = uuid();
  const ts = opts.startedAt;
  const snapshot = opts.exerciseId
    ? { exerciseId: opts.exerciseId, name: opts.name ?? opts.exerciseId, muscles: [], media: [] }
    : { name: opts.name ?? "Legacy", muscles: [], media: [] };
  await applySync(db, {
    sessions: [{ id: sid, status: opts.status, startedAt: ts, endedAt: null, pausedMs: 0, timezone: "UTC", updatedAt: ts }],
    sessionExercises: [{ id: eid, sessionId: sid, position: 0, snapshot, trackingType: "weighted_reps", replacedFrom: null, updatedAt: ts }],
    sets: opts.sets.map((s, i) => ({
      id: uuid(), sessionExerciseId: eid, setNumber: i + 1, targetReps: 12, targetWeight: 25,
      actualReps: s.r, actualWeight: s.w, unit: s.unit ?? "lb", durationSec: s.dur ?? null, distance: null,
      completedAt: s.done === false ? null : ts, note: null, updatedAt: ts,
    })),
  }, new Date());
  return sid;
}

beforeEach(async () => { db = await createTestDb(); n = 0; });

describe("lastSets", () => {
  it("returns the sets of the most recent COMPLETED session containing the exercise, ignoring abandoned/active ones", async () => {
    await seed({ status: "completed", startedAt: "2026-12-01T07:00:00.000Z", exerciseId: "fly", sets: [{ w: 20, r: 10 }] });
    await seed({ status: "completed", startedAt: "2026-12-05T07:00:00.000Z", exerciseId: "fly", sets: [{ w: 25, r: 12 }, { w: 22.5, r: 12 }, { w: 30, r: 8, done: false }] });
    await seed({ status: "abandoned", startedAt: "2026-12-07T07:00:00.000Z", exerciseId: "fly", sets: [{ w: 99, r: 1 }] });
    await seed({ status: "active", startedAt: "2026-12-08T07:00:00.000Z", exerciseId: "fly", sets: [{ w: 98, r: 1 }] });
    await seed({ status: "completed", startedAt: "2026-12-09T07:00:00.000Z", exerciseId: "squat", sets: [{ w: 200, r: 5 }] });

    expect(await lastSets(db, "fly")).toEqual([
      { setNumber: 1, actualReps: 12, actualWeight: 25, unit: "lb", durationSec: null },
      { setNumber: 2, actualReps: 12, actualWeight: 22.5, unit: "lb", durationSec: null },
    ]);
  });

  it("returns [] when the exercise was never in a completed session, or only in legacy snapshots without an id", async () => {
    await seed({ status: "abandoned", startedAt: "2026-12-07T07:00:00.000Z", exerciseId: "fly", sets: [{ w: 99, r: 1 }] });
    await seed({ status: "completed", startedAt: "2026-12-07T07:00:00.000Z", name: "fly", sets: [{ w: 1, r: 1 }] });
    expect(await lastSets(db, "fly")).toEqual([]);
  });
});

describe("GET /api/history/last-sets", () => {
  it("returns JSON sets for ?exerciseId and 400 without it", async () => {
    await seed({ status: "completed", startedAt: "2026-12-05T07:00:00.000Z", exerciseId: "fly", sets: [{ w: 25, r: 12, unit: "kg" }] });
    const ok = await GET(new Request("http://x/api/history/last-sets?exerciseId=fly"));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual([{ setNumber: 1, actualReps: 12, actualWeight: 25, unit: "kg", durationSec: null }]);
    expect((await GET(new Request("http://x/api/history/last-sets"))).status).toBe(400);
  });
});
