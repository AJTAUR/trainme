import { describe, expect, it } from "vitest";
import { SyncValidationError, parseSyncBatch } from "./validate";

const SID = "11111111-1111-4111-8111-111111111111";
const EID = "22222222-2222-4222-8222-222222222222";
const SETID = "33333333-3333-4333-8333-333333333333";

const valid = () => ({
  sessions: [{
    id: SID, status: "active", startedAt: "2026-12-01T07:00:00.000Z", endedAt: null,
    pausedMs: 0, timezone: "America/New_York", updatedAt: "2026-12-01T07:00:00.000Z",
  }],
  sessionExercises: [{
    id: EID, sessionId: SID, position: 0, snapshot: { name: "Squat", muscles: ["quads"], media: [] },
    trackingType: "weighted_reps", replacedFrom: null, updatedAt: "2026-12-01T07:00:00.000Z",
  }],
  sets: [{
    id: SETID, sessionExerciseId: EID, setNumber: 1, targetReps: 5, targetWeight: 100, actualReps: 5,
    actualWeight: 100, unit: "lb", durationSec: null, distance: null,
    completedAt: "2026-12-01T07:05:00.000Z", note: null, updatedAt: "2026-12-01T07:05:00.000Z",
  }],
});

const rejects = (input: unknown, msg: RegExp) => {
  expect(() => parseSyncBatch(input)).toThrow(SyncValidationError);
  expect(() => parseSyncBatch(input)).toThrow(msg);
};

describe("parseSyncBatch", () => {
  it("accepts a valid batch and returns an equal batch", () => {
    expect(parseSyncBatch(valid())).toEqual(valid());
  });

  it("treats missing arrays as empty and missing nullable fields as null", () => {
    const b = valid();
    const s: Record<string, unknown> = { ...b.sets[0] };
    delete s.note;
    delete s.distance;
    const out = parseSyncBatch({ sets: [s] });
    expect(out.sessions).toEqual([]);
    expect(out.sessionExercises).toEqual([]);
    expect(out.sets[0].note).toBeNull();
    expect(out.sets[0].distance).toBeNull();
  });

  it("drops unknown fields such as a client-sent userId", () => {
    const b = valid() as Record<string, unknown> & ReturnType<typeof valid>;
    (b.sessions[0] as Record<string, unknown>).userId = "evil";
    b.userId = "evil";
    const out = parseSyncBatch(b);
    expect(out.sessions[0]).not.toHaveProperty("userId");
    expect(out).not.toHaveProperty("userId");
  });

  it("rejects non-objects", () => {
    rejects(null, /batch/);
    rejects("x", /batch/);
    rejects({ sets: "nope" }, /sets/);
  });

  it("rejects a bad uuid", () => {
    const b = valid(); b.sets[0].id = "not-a-uuid";
    rejects(b, /sets\[0\]\.id/);
    const c = valid(); c.sessionExercises[0].sessionId = "123";
    rejects(c, /sessionExercises\[0\]\.sessionId/);
  });

  it("rejects a bad status, trackingType, unit", () => {
    const b = valid(); b.sessions[0].status = "running";
    rejects(b, /status/);
    const c = valid(); c.sessionExercises[0].trackingType = "yoga";
    rejects(c, /trackingType/);
    const d = valid(); d.sets[0].unit = "stone";
    rejects(d, /unit/);
  });

  it("rejects bad timestamps", () => {
    const b = valid(); b.sets[0].updatedAt = "yesterday";
    rejects(b, /updatedAt/);
    const c = valid(); c.sessions[0].startedAt = "2026-13-45T99:00:00Z";
    rejects(c, /startedAt/);
    const d = valid(); d.sets[0].completedAt = "2026-12-01";
    rejects(d, /completedAt/);
    // more than millisecond precision would silently tie after Date parsing
    const e = valid(); e.sets[0].updatedAt = "2026-12-01T07:05:00.0001Z";
    rejects(e, /updatedAt/);
    const f = valid(); f.sets[0].updatedAt = "2026-12-01T07:05:00.1+02:00";
    expect(() => parseSyncBatch(f)).not.toThrow();
  });

  it("rejects negative reps, non-integer setNumber, huge weight, negative pausedMs", () => {
    const b = valid(); b.sets[0].actualReps = -1;
    rejects(b, /actualReps/);
    const c = valid(); c.sets[0].setNumber = 1.5;
    rejects(c, /setNumber/);
    const d = valid(); d.sets[0].actualWeight = 1e9;
    rejects(d, /actualWeight/);
    const e = valid(); e.sessions[0].pausedMs = -5;
    rejects(e, /pausedMs/);
    const f = valid(); (f.sets[0] as Record<string, unknown>).actualWeight = "100";
    rejects(f, /actualWeight/);
  });

  it("rejects an invalid timezone and a malformed snapshot", () => {
    const b = valid(); b.sessions[0].timezone = "Mars/Olympus";
    rejects(b, /timezone/);
    const c = valid(); (c.sessionExercises[0] as Record<string, unknown>).snapshot = { name: "x" };
    rejects(c, /snapshot/);
  });

  it("keeps the section fields of a snapshot and rejects nonsense in them", () => {
    const base = { name: "Squat", muscles: ["quads"], media: [] };
    const withSnapshot = (extra: object) => {
      const b = valid(); (b.sessionExercises[0] as Record<string, unknown>).snapshot = { ...base, ...extra };
      return b;
    };
    const place = { section: "Superset", sectionPosition: 1, sectionRepeats: 3, setsPerRound: 2, note: "Slow", targetDurationsSec: [30, 45] };
    expect(parseSyncBatch(withSnapshot(place)).sessionExercises[0].snapshot).toEqual({ ...base, ...place });
    for (const bad of [{ section: "" }, { sectionPosition: -1 }, { sectionRepeats: 0 }, { sectionRepeats: 21 }, { setsPerRound: 1.5 }, { note: 4 }, { targetDurationsSec: ["x"] }]) {
      rejects(withSnapshot(bad), /snapshot/);
    }
  });

  it("keeps optional snapshot fields (exerciseId, mediaUrl, targetDurationSec) and stays backward compatible", () => {
    const b = valid();
    const snap = { name: "Plank", muscles: [], media: ["https://x/0.jpg"], exerciseId: "Plank", mediaUrl: null, targetDurationSec: 45 };
    (b.sessionExercises[0] as Record<string, unknown>).snapshot = snap;
    expect(parseSyncBatch(b).sessionExercises[0].snapshot).toEqual(snap);
    expect(Object.keys(parseSyncBatch(valid()).sessionExercises[0].snapshot)).toEqual(["name", "muscles", "media"]);
    const bad = valid(); (bad.sessionExercises[0] as Record<string, unknown>).snapshot = { ...snap, targetDurationSec: -1 };
    rejects(bad, /targetDurationSec/);
    const bad2 = valid(); (bad2.sessionExercises[0] as Record<string, unknown>).snapshot = { ...snap, exerciseId: 7 };
    rejects(bad2, /exerciseId/);
  });

  it("rejects an oversize batch (> 500 sets)", () => {
    const b = valid();
    b.sets = Array.from({ length: 501 }, () => ({ ...b.sets[0] }));
    rejects(b, /sets.*500/);
  });
});
