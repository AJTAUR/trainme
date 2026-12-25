// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { scheduleOverrides, scheduleVersions, settings, users, workoutTemplates } from "@/db/schema";
import { PartialMoveError, ScheduleError, getSchedule, moveWorkout, removeOverride, setAssignments, setOverride, setWeekdays } from "./scheduleApi";

let db: Db;
const ctx = { timezone: "UTC", today: "2026-12-10" };

beforeEach(async () => {
  db = await createTestDb();
  const [u] = await db.insert(users).values({ email: "o@x.com", passwordHash: "x" }).returning();
  await db.insert(settings).values({ userId: u.id, timezone: "UTC" });
});

describe("setWeekdays", () => {
  it("creates a version effective today and leaves earlier versions byte-identical", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-11-01", weekdays: [1, 3, 5] });
    const before = JSON.stringify(await db.select().from(scheduleVersions));
    await setWeekdays(db, [0, 2], ctx);
    const rows = await db.select().from(scheduleVersions);
    const old = rows.filter((r) => r.effectiveFrom === "2026-11-01");
    expect(JSON.stringify(old)).toBe(before);
    expect(rows.filter((r) => r.effectiveFrom === "2026-12-10").map((r) => r.weekdays)).toEqual([[0, 2]]);
  });

  it("updates in place when a version already starts today", async () => {
    await setWeekdays(db, [1], ctx);
    await setWeekdays(db, [2, 4], ctx);
    const rows = await db.select().from(scheduleVersions);
    expect(rows).toHaveLength(1);
    expect(rows[0].weekdays).toEqual([2, 4]);
  });

  it("rejects empty, duplicate and out-of-range weekdays", async () => {
    for (const bad of [[], [1, 1], [7], [-1], [1.5], "x"]) {
      await expect(setWeekdays(db, bad as never, ctx)).rejects.toBeInstanceOf(ScheduleError);
    }
  });
});

describe("overrides", () => {
  it("rejects a past override", async () => {
    await expect(setOverride(db, { date: "2026-12-09", scheduled: false }, ctx)).rejects.toThrow(/Past days/);
  });

  it("rejects malformed dates", async () => {
    await expect(setOverride(db, { date: "12/11/2026", scheduled: true }, ctx)).rejects.toBeInstanceOf(ScheduleError);
    await expect(setOverride(db, { date: "2026-02-31", scheduled: true }, ctx)).rejects.toBeInstanceOf(ScheduleError);
  });

  it("upserts by date and can be removed; past removal rejected", async () => {
    await setOverride(db, { date: "2026-12-12", scheduled: true }, ctx);
    await setOverride(db, { date: "2026-12-12", scheduled: false }, ctx);
    expect((await db.select().from(scheduleOverrides)).map((o) => [o.date, o.scheduled])).toEqual([["2026-12-12", false]]);
    await removeOverride(db, "2026-12-12", ctx);
    expect(await db.select().from(scheduleOverrides)).toHaveLength(0);
    await expect(removeOverride(db, "2026-12-01", ctx)).rejects.toBeInstanceOf(ScheduleError);
  });

  it("getSchedule returns versions, overrides, today and timezone", async () => {
    await setWeekdays(db, [1], ctx);
    await setOverride(db, { date: "2026-12-11", scheduled: true }, ctx);
    const s = await getSchedule(db, ctx);
    expect(s.today).toBe("2026-12-10");
    expect(s.timezone).toBe("UTC");
    expect(s.versions).toEqual([{ effectiveFrom: "2026-12-10", weekdays: [1] }]);
    expect(s.overrides).toEqual([{ date: "2026-12-11", scheduled: true }]);
  });
});

describe("moveWorkout", () => {
  beforeEach(async () => { await setWeekdays(db, [4], ctx); }); // Thursday = today (2026-12-10)

  it("adds the target and removes the source", async () => {
    await moveWorkout(db, { from: "2026-12-10", to: "2026-12-12" }, ctx);
    const o = (await getSchedule(db, ctx)).overrides;
    expect(o).toEqual([{ date: "2026-12-10", scheduled: false }, { date: "2026-12-12", scheduled: true }]);
  });

  it("rejects a target that is already scheduled, in the past, or equal to the source", async () => {
    await expect(moveWorkout(db, { from: "2026-12-10", to: "2026-12-17" }, ctx)).rejects.toThrow(/already scheduled/);
    await expect(moveWorkout(db, { from: "2026-12-10", to: "2026-12-09" }, ctx)).rejects.toThrow(/Past days/);
    await expect(moveWorkout(db, { from: "2026-12-10", to: "2026-12-10" }, ctx)).rejects.toBeInstanceOf(ScheduleError);
    await expect(moveWorkout(db, { from: "2026-12-11", to: "2026-12-12" }, ctx)).rejects.toThrow(/not scheduled/);
    await expect(moveWorkout(db, { from: "2026-12-09", to: "2026-12-12" }, ctx)).rejects.toThrow(/Past days/);
    expect(await db.select().from(scheduleOverrides)).toHaveLength(0);
  });

  it("if the second write fails the target stays scheduled and the source is untouched (no lost day)", async () => {
    let n = 0;
    const flaky = async (d: Db, o: { date: unknown; scheduled: unknown }, c: typeof ctx) => {
      if (++n === 2) throw new Error("network");
      return setOverride(d, o, c);
    };
    await expect(moveWorkout(db, { from: "2026-12-10", to: "2026-12-12" }, ctx, { writeOverride: flaky })).rejects.toBeInstanceOf(PartialMoveError);
    const s = await getSchedule(db, ctx);
    expect(s.overrides).toEqual([{ date: "2026-12-12", scheduled: true }]);
    expect(s.versions[0].weekdays).toEqual([4]);
  });
});

describe("assignments (which workout each weekday has)", () => {
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const versions = () => db.select().from(scheduleVersions).orderBy(scheduleVersions.effectiveFrom);
  beforeEach(async () => { await db.insert(workoutTemplates).values([{ id: A, name: "Test Upper" }, { id: B, name: "Test Lower" }]); });

  it("no plan yet: creates the version effective today with exactly the assigned days", async () => {
    await setAssignments(db, { assignments: { 0: A, 3: B.toUpperCase() } }, ctx);
    expect(await versions()).toEqual([expect.objectContaining({ effectiveFrom: "2026-12-10", weekdays: [0, 3], assignments: { 0: A, 3: B } })]);
    expect(await getSchedule(db, ctx)).toMatchObject({ assignments: { 0: A, 3: B }, versions: [{ assignments: { 0: A, 3: B } }] });
  });

  it("same days: the current version is updated in place, whenever it started", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-11-01", weekdays: [0, 3] });
    await setAssignments(db, { assignments: { 0: A } }, ctx);
    expect(await versions()).toEqual([expect.objectContaining({ effectiveFrom: "2026-11-01", weekdays: [0, 3], assignments: { 0: A } })]);
  });

  it("another set of days: a new version today, the old one (and so the past) untouched", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-11-01", weekdays: [3], assignments: { 3: A } });
    await setAssignments(db, { assignments: { 5: B } }, ctx); // a day not in the plan joins it
    await setAssignments(db, { weekdays: [5, 1], assignments: { 5: A } }, ctx);
    expect((await versions()).map((v) => [v.effectiveFrom, v.weekdays, v.assignments])).toEqual([
      ["2026-11-01", [3], { 3: A }], ["2026-12-10", [1, 5], { 5: A }],
    ]);
  });

  it("rejects bad days, ids, unknown workouts, assigned days outside weekdays, and an empty plan", async () => {
    for (const bad of [
      { assignments: { 7: A } }, { assignments: { "01": A } }, { assignments: { 0: "x" } }, { assignments: [A] }, { assignments: null },
      { assignments: { 0: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" } }, { weekdays: [1], assignments: { 0: A } }, { weekdays: [9], assignments: {} }, { assignments: {} },
    ]) await expect(setAssignments(db, bad, ctx), JSON.stringify(bad)).rejects.toBeInstanceOf(ScheduleError);
    expect(await versions()).toEqual([]);
  });

  it("changing only the weekdays keeps the workouts of the days that stay", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-11-01", weekdays: [0, 3], assignments: { 0: A, 3: B } });
    await setWeekdays(db, [3, 4], ctx);
    expect((await versions())[1]).toMatchObject({ effectiveFrom: "2026-12-10", weekdays: [3, 4], assignments: { 3: B } });
    await setWeekdays(db, [4], ctx);
    expect((await versions())[1]).toMatchObject({ weekdays: [4], assignments: {} });
  });

  it("an override can name its workout; moving a day takes the day's workout along", async () => {
    await setAssignments(db, { assignments: { 4: A } }, ctx); // Thursday = today
    await setOverride(db, { date: "2026-12-12", scheduled: true, templateId: B }, ctx);
    await moveWorkout(db, { from: "2026-12-10", to: "2026-12-11" }, ctx);
    expect((await getSchedule(db, ctx)).overrides).toEqual([
      { date: "2026-12-10", scheduled: false }, { date: "2026-12-11", scheduled: true, templateId: A }, { date: "2026-12-12", scheduled: true, templateId: B },
    ]);
    await expect(setOverride(db, { date: "2026-12-13", scheduled: true, templateId: "nope" }, ctx)).rejects.toBeInstanceOf(ScheduleError);
    await expect(setOverride(db, { date: "2026-12-13", scheduled: true, templateId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }, ctx)).rejects.toBeInstanceOf(ScheduleError);
  });
});

it.each(["2026-13-45", "2026-02-30", "2026-00-10", "0000-99-99", "nope", 5])("a date that does not exist is a 400, not a crash: %s", async (date) => {
  await expect(setOverride(db, { date, scheduled: true }, ctx)).rejects.toBeInstanceOf(ScheduleError);
  await expect(removeOverride(db, date, ctx)).rejects.toBeInstanceOf(ScheduleError);
  await expect(moveWorkout(db, { from: date, to: "2026-12-12" }, ctx)).rejects.toBeInstanceOf(ScheduleError);
});
