// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank, scheduleOverrides, scheduleVersions } from "@/db/schema";
import { createTemplate } from "@/lib/templates";
import { listWorkouts, plannedForDate, upcomingWorkouts } from "./workoutsApi";

let db: Db;
const ctx = { timezone: "UTC", today: "2026-12-10" }; // Thursday
let upper: string;
let extra: string;

beforeEach(async () => {
  db = await createTestDb();
  await db.insert(exerciseBank).values([{ id: "raise", name: "Test Raise", equipment: "dumbbell" }, { id: "hold", name: "Test Hold", equipment: "body only" }]);
  const items = [{ exerciseId: "raise", sets: [{ reps: 10, weight: 20, unit: "lb" }] }, { exerciseId: "hold", sets: [{ durationSec: 30 }] }];
  upper = (await createTemplate(db, { name: "Test Upper", sections: [{ name: "A", repeats: 3, items }] })).id;
  extra = (await createTemplate(db, { name: "Test Extra", kind: "extra", durationMins: 12, sections: [{ name: "A", items: [items[1]] }] })).id;
});

const upperCard = () => ({
  id: upper, name: "Test Upper", kind: "main", minutes: 10, minutesEstimated: true, exerciseCount: 2,
  equipment: [{ id: "dumbbells", label: "Dumbbells", maxWeight: 20, unit: "lb" }, { id: "bodyweight", label: "Bodyweight" }],
});
const extraCard = () => ({
  id: extra, name: "Test Extra", kind: "extra", minutes: 12, minutesEstimated: false, exerciseCount: 1, equipment: [{ id: "bodyweight", label: "Bodyweight" }],
});

it("lists cards, all or by kind", async () => {
  expect(await listWorkouts(db)).toEqual([upperCard(), extraCard()]);
  expect(await listWorkouts(db, "extra")).toEqual([extraCard()]);
  expect(await listWorkouts(db, "backup")).toEqual([]);
});

describe("planned workouts", () => {
  it("honours assignments, overrides and unassigned days", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-12-01", weekdays: [0, 4, 5], assignments: { 0: upper, 4: upper } });
    await db.insert(scheduleOverrides).values([
      { date: "2026-12-10", scheduled: false }, { date: "2026-12-12", scheduled: true, templateId: extra },
    ]);
    expect(await plannedForDate(db, ctx, "2026-12-13")).toEqual({ date: "2026-12-13", scheduled: true, workouts: [upperCard()] });
    expect(await plannedForDate(db, ctx, "2026-12-10")).toEqual({ date: "2026-12-10", scheduled: false, workouts: [] });
    expect(await upcomingWorkouts(db, ctx, 8)).toEqual({ today: "2026-12-10", days: [
      { date: "2026-12-11", scheduled: true, workouts: [] }, // a workout day without a chosen workout
      { date: "2026-12-12", scheduled: true, workouts: [extraCard()] },
      { date: "2026-12-13", scheduled: true, workouts: [upperCard()] },
      { date: "2026-12-17", scheduled: true, workouts: [upperCard()] },
    ] });
  });

  it("a plan made before assignments existed: weekday only", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-12-01", weekdays: [4] });
    expect(await plannedForDate(db, ctx, "2026-12-10")).toEqual({ date: "2026-12-10", scheduled: true, workouts: [] });
    expect((await upcomingWorkouts(db, ctx, 14)).days.map((d) => d.date)).toEqual(["2026-12-10", "2026-12-17"]);
  });

  it("an assignment to a workout that is gone counts as unassigned", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-12-01", weekdays: [4], assignments: { 4: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" } });
    expect((await plannedForDate(db, ctx, "2026-12-10")).workouts).toEqual([]);
  });
});
