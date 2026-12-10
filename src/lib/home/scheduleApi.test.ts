// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { scheduleOverrides, scheduleVersions, settings, users } from "@/db/schema";
import { PartialMoveError, ScheduleError, getSchedule, moveWorkout, removeOverride, setOverride, setWeekdays } from "./scheduleApi";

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
