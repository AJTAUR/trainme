// @vitest-environment node
import { sql } from "drizzle-orm";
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
  { given: "Slow Test March", matched: "Slow Test March", exerciseId: "custom_slow-test-march", score: 0, reason: "no-match", needsReview: true, createdCustom: true },
  { given: "Press Machine", matched: "Press Machine", exerciseId: "custom_press-machine", score: 0, reason: "no-match", needsReview: true, createdCustom: true },
  { given: "Push-Ups", matched: "Pushups", exerciseId: "Pushups", score: 1, reason: "same-name", needsReview: false, createdCustom: false },
  { given: "Leg Press Machine", matched: "Leg Press", exerciseId: "Leg_Press", score: 0.8, reason: "similar", needsReview: true, createdCustom: false },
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
      plan: {
        replace: false, weekdays: [0, 3], assignments: { 0: "Test Upper", 3: "Test Spare" }, addedWeekdays: [0, 3], removedWeekdays: [],
        changed: [{ weekday: 0, from: null, to: "Test Upper" }, { weekday: 3, from: null, to: "Test Spare" }],
      },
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

  describe("the weekly plan", () => {
    const OLD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const GONE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const versions = async () => (await db.select().from(scheduleVersions).orderBy(scheduleVersions.effectiveFrom)).map((v) => [v.effectiveFrom, v.weekdays, v.assignments]);
    const first = ["2026-01-01", [1, 3, 5, 6], { 1: OLD, 3: OLD, 6: GONE }];
    beforeEach(async () => {
      await db.insert(workoutTemplates).values({ id: OLD, name: "Test Old" });
      // Friday: a workout day with no workout. Saturday: its workout was deleted.
      await db.insert(scheduleVersions).values({ effectiveFrom: "2026-01-01", weekdays: [1, 3, 5, 6], assignments: { 1: OLD, 3: OLD, 6: GONE } });
    });

    it("is merged into the current one: days it does not name keep their workout", async () => {
      const dry = await (await post(full(), "?dryRun=1")).json();
      expect(await versions()).toEqual([first]);
      const body = await (await post(full())).json();
      expect(body.plan).toEqual({
        replace: false, weekdays: [0, 1, 3, 5, 6], assignments: { 0: "Test Upper", 1: "Test Old", 3: "Test Spare" }, addedWeekdays: [0], removedWeekdays: [],
        changed: [{ weekday: 0, from: null, to: "Test Upper" }, { weekday: 3, from: "Test Old", to: "Test Spare" }],
      });
      expect(dry.plan).toEqual(body.plan);
      const [upperId, spareId] = body.workouts.map((w: { id: string }) => w.id);
      expect(await versions()).toEqual([first, [today(), [0, 1, 3, 5, 6], { 0: upperId, 1: OLD, 3: spareId }]]);
      expect((await (await post(full())).json()).plan).toMatchObject({ addedWeekdays: [], removedWeekdays: [], changed: [] });
    });

    it("replaces the week only with replace: true, and says which days stop being workout days", async () => {
      const input = { ...full(), plan: { ...full().plan, replace: true } };
      const dry = await (await post(input, "?dryRun=1")).json();
      const body = await (await post(input)).json();
      expect(body.plan).toEqual({
        replace: true, weekdays: [0, 3], assignments: { 0: "Test Upper", 3: "Test Spare" }, addedWeekdays: [0], removedWeekdays: [1, 5, 6],
        changed: [{ weekday: 0, from: null, to: "Test Upper" }, { weekday: 1, from: "Test Old", to: null }, { weekday: 3, from: "Test Old", to: "Test Spare" }],
      });
      expect(dry.plan).toEqual(body.plan);
      expect((await versions()).map((v) => v.slice(0, 2))).toEqual([["2026-01-01", [1, 3, 5, 6]], [today(), [0, 3]]]);
    });
  });

  it("without a plan the schedule and goal stay as they are; a plan may name a saved workout", async () => {
    await post({ workouts: [upper()] });
    expect(await db.select().from(scheduleVersions)).toEqual([]);
    const res = await post({ workouts: [spare()], plan: { assignments: { 6: "Test Upper" } } });
    expect((await res.json()).plan).toMatchObject({ weekdays: [6], assignments: { 6: "Test Upper" } });
    expect((await db.select().from(settings))[0].goal).toBeNull();
  });

  /** Every table's rows, to show that nothing at all was written. */
  const snapshot = async () => {
    const { rows } = (await db.execute(sql.raw("select tablename from pg_tables where schemaname = 'public' order by 1"))) as unknown as { rows: { tablename: string }[] };
    const out: Record<string, unknown> = {};
    for (const { tablename } of rows) out[tablename] = ((await db.execute(sql.raw(`select * from "${tablename}"`))) as unknown as { rows: unknown[] }).rows;
    return out;
  };

  describe("dry run", () => {
    it.each<[string, object]>([["?dryRun=1", {}], ["?dryRun=true", {}], ["", { dryRun: true }], ["?dryRun=1", { dryRun: true }]])(
      "%j with %j in the body returns the report and writes nothing", async (qs, extra) => {
        const before = await snapshot();
        expect(Object.keys(before).length).toBeGreaterThan(8);
        const body = await (await post({ ...full(), ...extra }, qs)).json();
        expect(body).toMatchObject({ dryRun: true, exercises: REPORT, goal: "Stretch every day", plan: { weekdays: [0, 3] } });
        expect(body.workouts).toEqual([expect.objectContaining({ id: null, action: "created" }), expect.objectContaining({ id: null, action: "created" })]);
        expect(await snapshot()).toEqual(before);
      });

    it.each<[string, object]>([["?dryRun=0", {}], ["?dryRun=false", {}], ["", {}], ["", { dryRun: false }], ["?dryRun=0", { dryRun: false }]])(
      "%j with %j is a real import", async (qs, extra) => {
        expect(await (await post({ ...full(), ...extra }, qs)).json()).toMatchObject({ dryRun: false });
        expect(await db.select().from(workoutTemplates)).toHaveLength(2);
      });

    it.each<[string, object]>([
      ["?dryRun=yes", {}], ["?dryRun=", {}], ["?dryRun", {}], ["?dryRun=TRUE", {}], ["?dryRun=1&dryRun=0", {}], ["", { dryRun: "yes" }], ["", { dryRun: null }],
      ["?dryRun=1", { dryRun: false }], ["?dryRun=0", { dryRun: true }],
    ])("%j with %j is refused and writes nothing", async (qs, extra) => {
      const before = await snapshot();
      const res = await post({ ...full(), ...extra }, qs);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/dryRun/);
      expect(await snapshot()).toEqual(before);
    });
  });

  describe("all or nothing", () => {
    it("the same import twice at once makes nothing twice", async () => {
      const both = await Promise.all([post(full()), post(full())]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      const actions = (await Promise.all(both.map((r) => r.json()))).map((b) => b.workouts[0].action);
      expect(actions.sort()).toEqual(["created", "updated"]);
      expect(await db.select().from(workoutTemplates)).toHaveLength(2);
      expect(await db.select().from(workoutTemplateItems)).toHaveLength(5);
      expect(await db.select().from(exerciseBank)).toHaveLength(4);
      expect(await db.select().from(scheduleVersions)).toHaveLength(1);
    });

    it.each([
      ["the second workout", "alter table workout_templates add constraint test_fail check (name <> 'Test Spare')"],
      ["the plan", "alter table schedule_versions add constraint test_fail check (cardinality(weekdays) = 0)"],
      ["the goal", "alter table settings add constraint test_fail check (goal is null)"],
    ])("a failure at %s undoes everything", async (_n, breakIt) => {
      await db.execute(sql.raw(breakIt));
      const before = await snapshot();
      await expect(post(full())).rejects.toThrow();
      expect(await snapshot()).toEqual(before);
    });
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
    ["replace is not a boolean", { ...full(), plan: { assignments: { 0: "Test Upper" }, replace: "yes" } }], ["replace without a week", { ...full(), plan: { replace: true } }],
    ["unknown exercise id", one({ exercise: "A", exerciseId: "nope", sets: [{ reps: 5 }] })], ["exercise id of the wrong type", one({ exercise: "A", exerciseId: 5, sets: [{ reps: 5 }] })],
    ["both an id and custom", one({ exercise: "A", exerciseId: "Pushups", custom: true, sets: [{ reps: 5 }] })], ["custom is not a boolean", one({ exercise: "A", custom: "yes", sets: [{ reps: 5 }] })],
    ["NUL in an exercise name", one({ exercise: "A\u0000", sets: [{ reps: 5 }] })], ["NUL in an exercise id", one({ exercise: "A", exerciseId: "\u0000", sets: [{ reps: 5 }] })],
    ["NUL in a note", one({ exercise: "A", note: "\u0000", sets: [{ reps: 5 }] })], ["NUL in a workout name", { workouts: [{ ...spare(), name: "W\u0000" }] }],
    ["NUL in the goal", { ...full(), plan: { goal: "a\u0000b" } }],
    ["empty plan", { ...full(), plan: { assignments: {} } }], ["goal too long", { ...full(), plan: { assignments: { 0: "Test Upper" }, goal: "x".repeat(201) } }],
  ])("400 and nothing written: %s", async (_n, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(typeof (await res.json()).error).toBe("string");
    expect(await db.select().from(workoutTemplates)).toEqual([]);
    expect(await db.select().from(exerciseBank)).toHaveLength(2);
  });

  it("a wrong match can be corrected by hand: a library id, or a custom exercise", async () => {
    const item = (exercise: string, extra: object) => ({ exercise, sets: [{ reps: 5 }], ...extra });
    const input = { workouts: [{ name: "W", sections: [{ name: "S", items: [
      item("Test Odd Name", { exerciseId: "Leg_Press" }), item("Push-Ups", { custom: true }), item("Push-Ups", { custom: false }),
    ] }] }] };
    const wanted = [
      { given: "Test Odd Name", matched: "Leg Press", exerciseId: "Leg_Press", score: 1, reason: "chosen-id", needsReview: false, createdCustom: false },
      { given: "Push-Ups", matched: "Push-Ups", exerciseId: "custom_push-ups", score: 1, reason: "chosen-custom", needsReview: false, createdCustom: true },
      { given: "Push-Ups", matched: "Pushups", exerciseId: "Pushups", score: 1, reason: "same-name", needsReview: false, createdCustom: false },
    ];
    expect((await (await post(input, "?dryRun=1")).json()).exercises).toEqual(wanted);
    expect((await (await post(input)).json()).exercises).toEqual(wanted);
    const ids = async () => (await listTemplates(db))[0].items.map((i) => i.exerciseId);
    expect(await ids()).toEqual(["Leg_Press", "custom_push-ups", "Pushups"]);
    const again = (await (await post(input)).json()).exercises;
    expect(again[1]).toEqual({ ...wanted[1], createdCustom: false });
    expect(await db.select().from(exerciseBank)).toHaveLength(3);
  });

  it("300 different names are allowed, 301 are not", async () => {
    const many = (n: number) => ({ workouts: Array.from({ length: Math.ceil(n / 100) }, (_, w) => ({
      name: `W${w}`, sections: [{ name: "S", items: Array.from({ length: Math.min(100, n - w * 100) }, (_, i) => ({ exercise: `Invented ${w}x${i}`, sets: [{ reps: 5 }] })) }],
    })) });
    expect((await post(many(300), "?dryRun=1")).status).toBe(200);
    const res = await post(many(301), "?dryRun=1");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/300/);
  });

  it("names the workout in an error", async () => {
    const bad = { workouts: [upper(), { ...spare(), sections: [{ name: "S", repeats: 99, items: spare().sections[0].items }] }] };
    expect((await (await post(bad)).json()).error).toMatch(/Test Spare.*repeats/);
  });

  it("over 512 KB is 413", async () => {
    expect((await post(JSON.stringify({ workouts: [], pad: "x".repeat(513 * 1024) }))).status).toBe(413);
  });
});
