// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank, scheduleVersions, settings, users, workoutTemplateItems, workoutTemplates } from "@/db/schema";
import { listTemplates } from "@/lib/templates";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { POST } from "./route";

const post = (body: unknown, qs = "") =>
  POST(new Request(`http://x/api/templates/import${qs}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const today = () => new Date().toISOString().slice(0, 10);

/** Invented workouts only. */
const upper = () => ({
  name: "Test Upper", kind: "main", durationMins: 45,
  sections: [
    { name: "Warm-up", repeats: 1, items: [{ exercise: "Slow Test March", sets: [{ seconds: 60 }] }] },
    { name: "Superset", repeats: 3, items: [
      { exercise: "Press Machine", sets: [{ reps: 10, weight: 50, unit: "lb" }, { reps: 8, weight: 60, unit: "lb" }], note: "Seat at 4" },
      { exercise: "Push-Ups", sets: [{ reps: 15 }] },
    ] },
  ],
});
const spare = () => ({ name: "Test Spare", kind: "backup", sections: [{ name: "Only", items: [{ exercise: "press machine", sets: [{ reps: 5 }] }, { exercise: "Leg Press Machine", sets: [{ reps: 12, weight: 90 }] }] }] });
const full = () => ({ workouts: [upper(), spare()], plan: { assignments: { 0: "Test Upper", 3: "test spare" }, goal: " Stretch every day " } });

beforeEach(async () => {
  db = await createTestDb();
  const [u] = await db.insert(users).values({ email: "o@example.com", passwordHash: "x" }).returning();
  await db.insert(settings).values({ userId: u.id, timezone: "UTC", units: "kg" });
  await db.insert(exerciseBank).values([{ id: "Pushups", name: "Pushups", equipment: "body only" }, { id: "Leg_Press", name: "Leg Press", equipment: "machine" }]);
});

const REPORT = [
  { given: "Slow Test March", matched: "Slow Test March", exerciseId: "custom_slow-test-march", score: 0, createdCustom: true },
  { given: "Press Machine", matched: "Press Machine", exerciseId: "custom_press-machine", score: 0, createdCustom: true },
  { given: "Push-Ups", matched: "Pushups", exerciseId: "Pushups", score: 1, createdCustom: false },
  { given: "Leg Press Machine", matched: "Leg Press", exerciseId: "Leg_Press", score: 0.8, createdCustom: false },
];

describe("POST /api/templates/import", () => {
  it("creates workouts, custom exercises, the weekly plan and the goal, and reports every name", async () => {
    const res = await post(full());
    expect(res.status).toBe(200);
    const body = await res.json();
    const list = await listTemplates(db);
    const [a, b] = list;
    expect(body).toEqual({
      dryRun: false,
      workouts: [
        { name: "Test Upper", id: a.id, action: "created", sections: 2, exercises: 3 },
        { name: "Test Spare", id: b.id, action: "created", sections: 1, exercises: 2 },
      ],
      exercises: REPORT,
      plan: { weekdays: [0, 3], assignments: { 0: "Test Upper", 3: "Test Spare" } },
      goal: "Stretch every day",
    });
    expect(a).toMatchObject({ name: "Test Upper", kind: "main", durationMins: 45 });
    expect(a.sections).toEqual([
      { name: "Warm-up", repeats: 1, items: [{ exerciseId: "custom_slow-test-march", name: "Slow Test March", trackingType: "timed", sets: [{ durationSec: 60 }] }] },
      { name: "Superset", repeats: 3, items: [
        { exerciseId: "custom_press-machine", name: "Press Machine", trackingType: "weighted_reps", note: "Seat at 4", sets: upper().sections[1].items[0].sets },
        { exerciseId: "Pushups", name: "Pushups", trackingType: "bodyweight_reps", sets: [{ reps: 15 }] },
      ] },
    ]);
    // no unit given: the owner's unit
    expect(b.sections[0].items[1].sets).toEqual([{ reps: 12, weight: 90, unit: "kg" }]);
    expect(await db.select().from(scheduleVersions)).toEqual([
      expect.objectContaining({ effectiveFrom: today(), weekdays: [0, 3], assignments: { 0: a.id, 3: b.id } }),
    ]);
    expect((await db.select().from(settings))[0].goal).toBe("Stretch every day");
  });

  it("importing again updates by name: same ids, no duplicates, no second custom exercise", async () => {
    await post(full());
    const before = await listTemplates(db);
    const again = full();
    again.workouts[0].name = "test  UPPER";
    again.workouts[0].sections.pop();
    const body = await (await post(again)).json();
    expect(body.workouts.map((w: { action: string }) => w.action)).toEqual(["updated", "updated"]);
    expect(body.exercises.every((x: { createdCustom: boolean }) => !x.createdCustom)).toBe(true);
    const after = await listTemplates(db);
    expect(after.map((t) => t.id)).toEqual(before.map((t) => t.id));
    expect(after[0].sections).toHaveLength(1);
    expect(after[1]).toEqual(before[1]);
    expect(await db.select().from(exerciseBank)).toHaveLength(4);
    expect(await db.select().from(scheduleVersions)).toHaveLength(1);
  });

  it("the plan is the whole week: days it does not name are dropped, from today on only", async () => {
    await db.insert(scheduleVersions).values({ effectiveFrom: "2026-01-01", weekdays: [1, 5] });
    await post(full());
    const v = (await db.select().from(scheduleVersions)).map((x) => [x.effectiveFrom, x.weekdays]);
    expect(v).toEqual([["2026-01-01", [1, 5]], [today(), [0, 3]]]);
  });

  it("without a plan the schedule and goal stay as they are; a plan may name a saved workout", async () => {
    await post({ workouts: [upper()] });
    expect(await db.select().from(scheduleVersions)).toEqual([]);
    const res = await post({ workouts: [spare()], plan: { assignments: { 6: "Test Upper" } } });
    expect((await res.json()).plan).toEqual({ weekdays: [6], assignments: { 6: "Test Upper" } });
    expect((await db.select().from(settings))[0].goal).toBeNull();
  });

  it("?dryRun=1 returns the same report and writes nothing", async () => {
    const body = await (await post(full(), "?dryRun=1")).json();
    expect(body).toMatchObject({ dryRun: true, exercises: REPORT, goal: "Stretch every day", plan: { weekdays: [0, 3] } });
    expect(body.workouts).toEqual([expect.objectContaining({ id: null, action: "created" }), expect.objectContaining({ id: null, action: "created" })]);
    expect(await db.select().from(workoutTemplates)).toEqual([]);
    expect(await db.select().from(workoutTemplateItems)).toEqual([]);
    expect(await db.select().from(exerciseBank)).toHaveLength(2);
    expect(await db.select().from(scheduleVersions)).toEqual([]);
    expect((await db.select().from(settings))[0].goal).toBeNull();
  });

  const one = (item: object) => ({ workouts: [{ name: "W", sections: [{ name: "S", items: [item] }] }] });
  it.each<[string, unknown]>([
    ["not an object", []], ["no workouts", { workouts: [] }], ["51 workouts", { workouts: Array.from({ length: 51 }, (_, i) => ({ ...spare(), name: `W${i}` })) }],
    ["workout without a name", { workouts: [{ ...spare(), name: " " }] }], ["workout without sections", { workouts: [{ name: "W" }] }],
    ["the same workout twice", { workouts: [spare(), { ...spare(), name: "TEST SPARE" }] }],
    ["item without exercise", one({ sets: [{ reps: 5 }] })], ["blank exercise", one({ exercise: "  ", sets: [{ reps: 5 }] })],
    ["long exercise name", one({ exercise: "x".repeat(101), sets: [{ reps: 5 }] })], ["no sets", one({ exercise: "A" })],
    ["bad seconds", one({ exercise: "A", sets: [{ seconds: -5 }] })], ["bad unit", one({ exercise: "A", sets: [{ reps: 5, weight: 5, unit: "st" }] })],
    ["plan names an unknown workout", { ...full(), plan: { assignments: { 0: "Nope" } } }], ["bad weekday", { ...full(), plan: { assignments: { 7: "Test Upper" } } }],
    ["empty plan", { ...full(), plan: { assignments: {} } }], ["goal too long", { ...full(), plan: { assignments: { 0: "Test Upper" }, goal: "x".repeat(201) } }],
  ])("400 and nothing written: %s", async (_n, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(typeof (await res.json()).error).toBe("string");
    expect(await db.select().from(workoutTemplates)).toEqual([]);
    expect(await db.select().from(exerciseBank)).toHaveLength(2);
  });

  it("names the workout in an error", async () => {
    const bad = { workouts: [upper(), { ...spare(), sections: [{ name: "S", repeats: 99, items: spare().sections[0].items }] }] };
    expect((await (await post(bad)).json()).error).toMatch(/Test Spare.*repeats/);
  });

  it("over 512 KB is 413", async () => {
    expect((await post(JSON.stringify({ workouts: [], pad: "x".repeat(513 * 1024) }))).status).toBe(413);
  });
});
