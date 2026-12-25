import { describe, it, expect } from "vitest";
import { computeStreak, type CompletedSession } from "./streak";
import type { ScheduleVersion } from "./schedule";

const v1: ScheduleVersion[] = [{ effectiveFrom: "2026-12-01", weekdays: [0, 2, 4] }];
const s = (id: string, startedAt: string, timezone = "UTC"): CompletedSession => ({ id, startedAt, timezone });
const day = (d: string) => s(d, `${d}T12:00:00Z`);

describe("computeStreak", () => {
  const today = "2026-12-09"; // Wed

  it("counts all completed scheduled days", () => {
    const r = computeStreak({ today, versions: v1, overrides: [], sessions: ["2026-12-01", "2026-12-03", "2026-12-06", "2026-12-08"].map(day) });
    expect(r).toEqual({ current: 4, longest: 4, total: 4, daysSinceLastMiss: null, bonus: 0 });
  });

  it("a miss resets current and sets daysSinceLastMiss", () => {
    const r = computeStreak({ today, versions: v1, overrides: [], sessions: ["2026-12-01", "2026-12-03", "2026-12-08"].map(day) });
    expect(r.current).toBe(1);
    expect(r.longest).toBe(2);
    expect(r.total).toBe(3);
    expect(r.daysSinceLastMiss).toBe(3);
  });

  it("scheduled today not done is neither a miss nor counted", () => {
    const r = computeStreak({ today: "2026-12-08", versions: v1, overrides: [], sessions: ["2026-12-01", "2026-12-03", "2026-12-06"].map(day) });
    expect(r).toEqual({ current: 3, longest: 3, total: 3, daysSinceLastMiss: null, bonus: 0 });
  });

  it("scheduled today done is counted", () => {
    const r = computeStreak({ today: "2026-12-08", versions: v1, overrides: [], sessions: ["2026-12-01", "2026-12-03", "2026-12-06", "2026-12-08"].map(day) });
    expect(r.current).toBe(4);
    expect(r.total).toBe(4);
  });

  it("two sessions on one day give one credit", () => {
    const r = computeStreak({
      today: "2026-12-02", versions: v1, overrides: [],
      sessions: [s("a", "2026-12-01T08:00:00Z"), s("b", "2026-12-01T18:00:00Z")],
    });
    expect(r.total).toBe(1);
    expect(r.current).toBe(1);
  });

  it("session on an unscheduled day is bonus and leaves the streak unchanged", () => {
    const base = ["2026-12-01", "2026-12-03", "2026-12-06", "2026-12-08"].map(day);
    const r = computeStreak({ today, versions: v1, overrides: [], sessions: [...base, day("2026-12-07")] }); // Mon
    expect(r).toEqual({ current: 4, longest: 4, total: 4, daysSinceLastMiss: null, bonus: 1 });
  });

  it("moving a workout before its day ends avoids a miss", () => {
    const overrides = [
      { date: "2026-12-08", scheduled: false },
      { date: "2026-12-10", scheduled: true },
    ];
    const sessions = ["2026-12-01", "2026-12-03", "2026-12-06"].map(day);
    const r = computeStreak({ today: "2026-12-08", versions: v1, overrides, sessions });
    expect(r.current).toBe(3);
    expect(r.daysSinceLastMiss).toBeNull();
    // later, the moved workout is done on the new date
    const r2 = computeStreak({ today: "2026-12-10", versions: v1, overrides, sessions: [...sessions, day("2026-12-10")] });
    expect(r2.current).toBe(4);
    expect(r2.daysSinceLastMiss).toBeNull();
  });

  it("a later pattern version does not alter already-computed past days", () => {
    const v2: ScheduleVersion[] = [...v1, { effectiveFrom: "2026-12-10", weekdays: [1, 3, 5] }];
    const sessions = ["2026-12-01", "2026-12-03", "2026-12-06", "2026-12-08"].map(day);
    const a = computeStreak({ today, versions: v1, overrides: [], sessions });
    const b = computeStreak({ today, versions: v2, overrides: [], sessions });
    expect(b).toEqual(a);
  });

  it("credits a session to the local date it started (New York)", () => {
    // 2026-12-04T04:50Z is Thu 2026-12-03 23:50 in New York
    const r = computeStreak({ today: "2026-12-04", versions: v1, overrides: [], sessions: [s("x", "2026-12-04T04:50:00Z", "America/New_York")] });
    expect(r.total).toBe(1);
    expect(r.bonus).toBe(0);
    // Dec 1 missed, Dec 3 done (credited to Thursday, not Friday)
    expect(r.current).toBe(1);
    expect(r.daysSinceLastMiss).toBe(3);
  });

  it("uses each session's own timezone, mixed with NY sessions", () => {
    const sessions = [
      s("ny", "2026-12-04T04:50:00Z", "America/New_York"), // Dec 3 local
      s("la", "2026-12-07T03:00:00Z", "America/Los_Angeles"), // Dec 6 19:00 local (Sun)
      s("utc", "2026-12-01T10:00:00Z", "UTC"),
    ];
    const r = computeStreak({ today: "2026-12-07", versions: v1, overrides: [], sessions });
    expect(r.total).toBe(3);
    expect(r.current).toBe(3);
    expect(r.bonus).toBe(0);
  });

  it("handles the DST fall-back day with a schedule on 2026-11-01", () => {
    const v: ScheduleVersion[] = [{ effectiveFrom: "2026-10-25", weekdays: [0] }];
    const r = computeStreak({ today: "2026-11-02", versions: v, overrides: [], sessions: [s("a", "2026-10-25T14:00:00Z", "America/New_York"), s("b", "2026-11-01T05:30:00Z", "America/New_York")] });
    expect(r.total).toBe(2);
    expect(r.current).toBe(2);
  });

  it("ignores sessions after today and returns zeros with no history", () => {
    expect(computeStreak({ today, versions: [], overrides: [], sessions: [] })).toEqual({ current: 0, longest: 0, total: 0, daysSinceLastMiss: null, bonus: 0 });
    const r = computeStreak({ today, versions: v1, overrides: [], sessions: [day("2026-12-10")] });
    expect(r.total).toBe(0);
    expect(r.bonus).toBe(0);
  });

  it("session before the first version is bonus", () => {
    const r = computeStreak({ today, versions: v1, overrides: [], sessions: [day("2026-11-26")] });
    expect(r.bonus).toBe(1);
    expect(r.total).toBe(0);
  });
});

it("which workout a day has never changes the streak: only whether the day is scheduled", () => {
  const sessions = [day("2026-12-01"), day("2026-12-05"), day("2026-12-08")];
  const overrides = [{ date: "2026-12-03", scheduled: false }, { date: "2026-12-05", scheduled: true }];
  const base = { today: "2026-12-09", sessions };
  const before = computeStreak({ ...base, versions: v1, overrides });
  expect(before).toEqual({ current: 1, longest: 2, total: 3, daysSinceLastMiss: 3, bonus: 0 });
  expect(computeStreak({
    ...base,
    versions: v1.map((v) => ({ ...v, assignments: { 0: "a", 2: "b", 4: "a" } })),
    overrides: overrides.map((o) => ({ ...o, templateId: "a" })),
  })).toEqual(before);
});
