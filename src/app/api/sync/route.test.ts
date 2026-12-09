// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { sessionSets, sessions } from "@/db/schema";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { POST } from "./route";

const SID = "11111111-1111-4111-8111-111111111111";
const EID = "22222222-2222-4222-8222-222222222222";
const SETID = "33333333-3333-4333-8333-333333333333";
const body = {
  sessions: [{
    id: SID, status: "completed", startedAt: "2026-12-01T07:00:00.000Z", endedAt: "2026-12-01T08:00:00.000Z",
    pausedMs: 0, timezone: "UTC", updatedAt: "2026-12-01T08:00:00.000Z", userId: "someone-else",
  }],
  sessionExercises: [{
    id: EID, sessionId: SID, position: 0, snapshot: { name: "Squat", muscles: [], media: [] },
    trackingType: "weighted_reps", replacedFrom: null, updatedAt: "2026-12-01T07:00:00.000Z",
  }],
  sets: [{
    id: SETID, sessionExerciseId: EID, setNumber: 1, targetReps: 5, targetWeight: 100, actualReps: 5,
    actualWeight: 100, unit: "lb", durationSec: null, distance: null,
    completedAt: "2026-12-01T07:05:00.000Z", note: null, updatedAt: "2026-12-01T07:05:00.000Z",
  }],
};
const req = (raw: string) =>
  new Request("http://x/api/sync", { method: "POST", body: raw, headers: { "content-type": "application/json" } });

beforeEach(async () => { db = await createTestDb(); });

describe("POST /api/sync", () => {
  it("applies the batch and returns 204; a retry does not duplicate", async () => {
    const before = Date.now();
    expect((await POST(req(JSON.stringify(body)))).status).toBe(204);
    expect((await POST(req(JSON.stringify(body)))).status).toBe(204);
    expect(await db.select().from(sessionSets)).toHaveLength(1);
    const [s] = await db.select().from(sessions);
    expect(s.receivedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it("returns 400 for invalid JSON, an invalid batch, and an unknown parent", async () => {
    expect((await POST(req("{nope"))).status).toBe(400);
    const bad = await POST(req(JSON.stringify({ ...body, sets: [{ ...body.sets[0], actualReps: -1 }] })));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toMatch(/actualReps/);
    const orphan = await POST(req(JSON.stringify({ sessions: [], sessionExercises: [], sets: body.sets })));
    expect(orphan.status).toBe(400);
    expect(await db.select().from(sessionSets)).toHaveLength(0);
  });
});
