// @vitest-environment node
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { computeStreak } from "./streak";
import { exerciseBank, scheduleOverrides, scheduleVersions, sessionExercises, sessionSets, sessions } from "@/db/schema";
import {
  TemplateValidationError, convertTemplatesUnit, createTemplate, deleteTemplate, getTemplate,
  listTemplates, updateTemplate, type TemplateItem,
} from "./templates";

const TODAY = "2026-12-25";
let db: Db;
async function streakNow() {
  const v = (await db.select().from(scheduleVersions)).map((x) => ({ effectiveFrom: x.effectiveFrom, weekdays: x.weekdays }));
  const rows = await db.select().from(sessions);
  return computeStreak({
    today: TODAY, versions: v, overrides: [],
    sessions: rows.map((r) => ({ id: r.id, startedAt: r.startedAt.toISOString(), timezone: r.timezone })),
  });
}
const squat: TemplateItem = { exerciseId: "squat", trackingType: "weighted_reps", sets: 3, reps: 5, weight: 20, unit: "lb" };
const plank: TemplateItem = { exerciseId: "plank", trackingType: "timed", sets: 2, durationSec: 60, unit: "lb" };
const pushup: TemplateItem = { exerciseId: "pushup", trackingType: "bodyweight_reps", sets: 3, reps: 10, unit: "lb" };

beforeEach(async () => {
  db = await createTestDb();
  await db.insert(exerciseBank).values([
    { id: "squat", name: "Squat" }, { id: "plank", name: "Plank" }, { id: "pushup", name: "Push-up" },
  ]);
});

describe("templates", () => {
  it("creates a template with 2 items and reads it back in order", async () => {
    const t = await createTemplate(db, { name: "Day A", items: [squat, plank] });
    const all = await listTemplates(db);
    expect(all).toHaveLength(1);
    expect(all[0].id).toBe(t.id);
    expect(all[0].name).toBe("Day A");
    expect(all[0].items).toEqual([squat, plank]);
  });

  it("PUT replaces items and keeps order", async () => {
    const t = await createTemplate(db, { name: "Day A", items: [squat, plank] });
    await updateTemplate(db, t.id, { name: "Day B", items: [pushup, squat] });
    const [r] = await listTemplates(db);
    expect(r.name).toBe("Day B");
    expect(r.items).toEqual([pushup, squat]);
  });

  it("a write the database rejects changes nothing: the replace is one atomic statement", async () => {
    const t = await createTemplate(db, { name: "Day A", items: [squat, plank] });
    await db.execute(sql.raw("alter table workout_template_items add constraint no_pushup check (exercise_id <> 'pushup')"));
    await expect(updateTemplate(db, t.id, { name: "Day B", items: [squat, pushup] })).rejects.toThrow();
    const [after] = await listTemplates(db);
    expect(after.name).toBe("Day A");
    expect(after.items).toEqual([squat, plank]);
    await expect(createTemplate(db, { name: "Day C", items: [squat, pushup] })).rejects.toThrow();
    expect(await listTemplates(db)).toHaveLength(1);
  });

  it("update of a missing template returns null", async () => {
    expect(await updateTemplate(db, "00000000-0000-4000-8000-000000000000", { name: "x", items: [squat] })).toBeNull();
  });

  it("DELETE removes template and items", async () => {
    const t = await createTemplate(db, { name: "Day A", items: [squat, plank] });
    expect(await deleteTemplate(db, t.id, TODAY)).toEqual({ removedFromPlan: [] });
    expect(await listTemplates(db)).toEqual([]);
    const { workoutTemplateItems } = await import("@/db/schema");
    expect(await db.select().from(workoutTemplateItems)).toEqual([]);
    expect(await deleteTemplate(db, t.id, TODAY)).toBeNull();
  });

  it.each([
    ["timed without duration", { name: "x", items: [{ ...plank, durationSec: undefined }] }],
    ["sets 0", { name: "x", items: [{ ...squat, sets: 0 }] }],
    ["sets 21", { name: "x", items: [{ ...squat, sets: 21 }] }],
    ["fractional sets", { name: "x", items: [{ ...squat, sets: 2.5 }] }],
    ["weighted_reps without reps", { name: "x", items: [{ ...squat, reps: undefined }] }],
    ["reps 201", { name: "x", items: [{ ...squat, reps: 201 }] }],
    ["negative weight", { name: "x", items: [{ ...squat, weight: -1 }] }],
    ["duration 7201", { name: "x", items: [{ ...plank, durationSec: 7201 }] }],
    ["empty name", { name: " ", items: [squat] }],
    ["bad unit", { name: "x", items: [{ ...squat, unit: "stone" }] }],
  ])("rejects invalid payload: %s", async (_n, payload) => {
    await expect(createTemplate(db, payload)).rejects.toBeInstanceOf(TemplateValidationError);
    expect(await listTemplates(db)).toEqual([]);
  });

  it("allows decimal weights", async () => {
    await createTemplate(db, { name: "x", items: [{ ...squat, weight: 22.5 }] });
    expect((await listTemplates(db))[0].items[0].weight).toBe(22.5);
  });
});

describe("convertTemplatesUnit", () => {
  it("converts template weights, skips null, leaves session history alone", async () => {
    await createTemplate(db, { name: "Day A", items: [squat, pushup] });
    const sid = "11111111-1111-4111-8111-111111111111";
    const seid = "22222222-2222-4222-8222-222222222222";
    await db.insert(sessions).values({ id: sid, status: "completed", startedAt: new Date(), timezone: "UTC" });
    await db.insert(sessionExercises).values({
      id: seid, sessionId: sid, position: 0, snapshot: { name: "Squat", muscles: [], media: [] }, trackingType: "weighted_reps",
    });
    await db.insert(sessionSets).values({
      id: "33333333-3333-4333-8333-333333333333", sessionExerciseId: seid, setNumber: 1, actualWeight: 20, unit: "lb",
    });

    await convertTemplatesUnit(db, "kg");

    const [t] = await listTemplates(db);
    expect(t.items[0]).toMatchObject({ weight: 10, unit: "kg" });
    expect(t.items[1].weight).toBeUndefined();
    expect(t.items[1].unit).toBe("kg");
    const [set] = await db.select().from(sessionSets);
    expect(set.actualWeight).toBe(20);
    expect(set.unit).toBe("lb");
  });
});

describe("sectioned templates", () => {
  const input = {
    name: "Test Upper", kind: "extra", durationMins: 40, notes: "Easy pace",
    sections: [
      { name: "Warm-up", repeats: 1, items: [{ exerciseId: "plank", trackingType: "timed", sets: [{ durationSec: 30 }] }] },
      { name: "Superset", repeats: 3, items: [
        { exerciseId: "squat", trackingType: "weighted_reps", sets: [{ reps: 10, weight: 50, unit: "lb" }, { reps: 8, weight: 60, unit: "lb" }], note: "Slow down" },
        { exerciseId: "pushup", sets: [{ reps: 15 }] },
      ] },
    ],
  };

  it("saves and returns sections, kind, minutes, notes and equipment, plus flat items for older screens", async () => {
    await db.update(exerciseBank).set({ equipment: "barbell" }).where(eq(exerciseBank.id, "squat"));
    const t = await createTemplate(db, input);
    expect(await getTemplate(db, t.id)).toEqual(t);
    expect(await listTemplates(db)).toEqual([t]);
    expect(t).toMatchObject({ name: "Test Upper", kind: "extra", durationMins: 40, notes: "Easy pace" });
    // work 30 + 3*(30+24+45) s, 9 rests of 60 s = 867 s
    expect(t.estimatedMinutes).toBe(15);
    expect(t.equipment.map((e) => e.id)).toEqual(["barbell", "bodyweight"]);
    expect(t.sections).toEqual([
      { name: "Warm-up", repeats: 1, items: [{ exerciseId: "plank", name: "Plank", trackingType: "timed", sets: [{ durationSec: 30 }] }] },
      { name: "Superset", repeats: 3, items: [
        { exerciseId: "squat", name: "Squat", trackingType: "weighted_reps", note: "Slow down", sets: input.sections[1].items[0].sets },
        { exerciseId: "pushup", name: "Push-up", trackingType: "bodyweight_reps", sets: [{ reps: 15 }] },
      ] },
    ]);
    expect(t.items).toEqual([
      { exerciseId: "plank", trackingType: "timed", sets: 1, durationSec: 30, unit: "lb", section: "Warm-up", sectionPosition: 0, sectionRepeats: 1 },
      { exerciseId: "squat", trackingType: "weighted_reps", sets: 2, reps: 10, weight: 50, unit: "lb", note: "Slow down",
        section: "Superset", sectionPosition: 1, sectionRepeats: 3, setsDetail: input.sections[1].items[0].sets },
      { exerciseId: "pushup", trackingType: "bodyweight_reps", sets: 1, reps: 15, unit: "lb", section: "Superset", sectionPosition: 1, sectionRepeats: 3 },
    ]);
  });

  it("an update that sends back the returned sections changes nothing", async () => {
    const t = await createTemplate(db, input);
    expect(await updateTemplate(db, t.id, { name: t.name, sections: t.sections })).toEqual(t);
  });

  it("a legacy template reads as one section and its items keep exactly the old shape", async () => {
    const t = await createTemplate(db, { name: "Day A", items: [squat, plank] });
    expect(t).toMatchObject({ kind: "main", durationMins: null, notes: null });
    expect(t.items).toEqual([squat, plank]);
    expect(t.sections).toEqual([{ name: "Workout", repeats: 1, items: [
      { exerciseId: "squat", name: "Squat", trackingType: "weighted_reps", sets: Array(3).fill({ reps: 5, weight: 20, unit: "lb" }) },
      { exerciseId: "plank", name: "Plank", trackingType: "timed", sets: Array(2).fill({ durationSec: 60 }) },
    ] }]);
  });

  describe("an older screen saving flat items of a sectioned template", () => {
    it("keeps kind, minutes, notes, sections, notes per exercise and per-set targets", async () => {
      const t = await createTemplate(db, input);
      expect(await updateTemplate(db, t.id, { name: t.name, items: t.items })).toEqual(t);
    });
    it("null clears minutes and notes", async () => {
      const t = await createTemplate(db, input);
      expect(await updateTemplate(db, t.id, { name: t.name, items: t.items, durationMins: null, notes: null })).toMatchObject({ durationMins: null, notes: null, kind: "extra" });
    });
    it("a new item without a section joins the section of the item before it", async () => {
      const t = await createTemplate(db, input);
      const u = await updateTemplate(db, t.id, { name: t.name, items: [...t.items, squat] });
      expect(u!.sections.map((s) => s.items.length)).toEqual([1, 3]);
    });
    it("more or fewer sets extend or cut the per-set targets; a changed target replaces them", async () => {
      const t = await createTemplate(db, input);
      const save = async (patch: Partial<TemplateItem>) =>
        (await updateTemplate(db, t.id, { name: t.name, items: t.items.map((i) => (i.exerciseId === "squat" ? { ...i, ...patch } : i)) }))!.sections[1].items[0].sets;
      const [a, b] = input.sections[1].items[0].sets;
      expect(await save({ sets: 3 })).toEqual([a, b, b]);
      expect(await save({ sets: 1 })).toEqual([a]);
      expect(await save({ reps: 12 })).toEqual([{ reps: 12, weight: 50, unit: "lb" }, { reps: 12, weight: 50, unit: "lb" }]);
    });
    it("items moved between sections are stored in play order with sections renumbered from 0", async () => {
      const t = await createTemplate(db, input);
      const [p, s, u] = t.items;
      const out = await updateTemplate(db, t.id, { name: t.name, items: [s, u, { ...p, sectionPosition: 7 }] });
      expect(out!.items.map((i) => [i.exerciseId, i.sectionPosition])).toEqual([["squat", 0], ["pushup", 0], ["plank", 1]]);
    });
  });

  const sec = (over: object = {}, item: object = {}) => ({
    name: "x", sections: [{ name: "S", repeats: 1, items: [{ exerciseId: "squat", trackingType: "weighted_reps", sets: [{ reps: 5 }], ...item }], ...over }],
  });
  it.each<[string, object]>([
    ["repeats 0", sec({ repeats: 0 })], ["repeats 21", sec({ repeats: 21 })], ["repeats 1.5", sec({ repeats: 1.5 })],
    ["empty section name", sec({ name: "  " })], ["long section name", sec({ name: "x".repeat(61) })],
    ["empty section", sec({ items: [] })], ["no sets", sec({}, { sets: [] })], ["21 sets", sec({}, { sets: Array(21).fill({ reps: 5 }) })],
    ["reps 0", sec({}, { sets: [{ reps: 0 }] })], ["empty set", sec({}, { sets: [{}] })], ["set not an object", sec({}, { sets: [5] })],
    ["weight without unit", sec({}, { sets: [{ reps: 5, weight: 10 }] })], ["negative weight", sec({}, { sets: [{ reps: 5, weight: -1, unit: "lb" }] })],
    ["bad unit", sec({}, { sets: [{ reps: 5, weight: 1, unit: "st" }] })], ["7201 seconds", sec({}, { sets: [{ durationSec: 7201 }] })],
    ["timed set without seconds", sec({}, { trackingType: "timed", sets: [{ reps: 5 }] })],
    ["long note", sec({}, { note: "x".repeat(501) })], ["note not text", sec({}, { note: 5 })],
    ["unknown exercise", sec({}, { exerciseId: "nope" })], ["bad kind", { ...sec(), kind: "other" }],
    ["0 minutes", { ...sec(), durationMins: 0 }], ["601 minutes", { ...sec(), durationMins: 601 }], ["long notes", { ...sec(), notes: "x".repeat(2001) }],
    ["31 sections", { name: "x", sections: Array(31).fill(sec().sections[0]) }],
    ["101 exercises", sec({ items: Array(101).fill(sec().sections[0].items[0]) })],
    ["more than 1000 sets over all rounds", sec({ repeats: 20, items: Array(3).fill({ exerciseId: "squat", sets: Array(20).fill({ reps: 5 }) }) })],
    ["flat item with repeats 21", { name: "x", items: [{ ...squat, section: "S", sectionPosition: 0, sectionRepeats: 21 }] }],
    ["neither items nor sections", { name: "x" }],
  ])("rejects %s", async (_n, payload) => {
    await expect(createTemplate(db, payload)).rejects.toBeInstanceOf(TemplateValidationError);
    expect(await listTemplates(db)).toEqual([]);
  });

  it("unit conversion also converts per-set targets", async () => {
    const t = await createTemplate(db, input);
    expect(await convertTemplatesUnit(db, "kg")).toBe(1);
    const after = await getTemplate(db, t.id);
    expect(after!.sections[1].items[0].sets).toEqual([{ reps: 10, weight: 25, unit: "kg" }, { reps: 8, weight: 25, unit: "kg" }]);
    expect(await convertTemplatesUnit(db, "kg")).toBe(0);
  });

  describe("deleting a workout that is in the plan", () => {
    const setup = async () => {
      const [a, b] = [await createTemplate(db, input), await createTemplate(db, { name: "B", items: [squat] })];
      return { a, b };
    };
    const versions = () => db.select().from(scheduleVersions).orderBy(scheduleVersions.effectiveFrom);

    it("starts a new version today: its days become rest days, the old version is untouched", async () => {
      const { a, b } = await setup();
      await db.insert(scheduleVersions).values({ effectiveFrom: "2026-12-01", weekdays: [0, 2], assignments: { 0: a.id, 2: b.id } });
      expect(await deleteTemplate(db, a.id, TODAY)).toEqual({ removedFromPlan: ["Sun"] });
      const [old, fresh] = await versions();
      expect(old).toMatchObject({ weekdays: [0, 2], assignments: { 0: a.id, 2: b.id } });
      expect(fresh).toMatchObject({ effectiveFrom: TODAY, weekdays: [2], assignments: { 2: b.id } });
    });

    it("edits in place when the version started today, and reports every weekday", async () => {
      const { a } = await setup();
      await db.insert(scheduleVersions).values({ effectiveFrom: TODAY, weekdays: [1, 3, 5], assignments: { 1: a.id, 5: a.id } });
      expect(await deleteTemplate(db, a.id, TODAY)).toEqual({ removedFromPlan: ["Mon", "Fri"] });
      expect(await versions()).toMatchObject([{ weekdays: [3], assignments: {} }]);
    });

    it("clears overrides from today on that point to it, keeps past ones and other workouts'", async () => {
      const { a, b } = await setup();
      await db.insert(scheduleOverrides).values([
        { date: "2026-12-20", scheduled: true, templateId: a.id },
        { date: "2026-12-26", scheduled: true, templateId: a.id },
        { date: "2026-12-27", scheduled: true, templateId: b.id },
      ]);
      await deleteTemplate(db, a.id, TODAY);
      const rows = await db.select().from(scheduleOverrides).orderBy(scheduleOverrides.date);
      expect(rows.map((r) => [r.date, r.templateId])).toEqual([["2026-12-20", null], ["2026-12-27", b.id]]);
    });

    it("leaves sessions and the streak as they were", async () => {
      const { a } = await setup();
      await db.insert(scheduleVersions).values({ effectiveFrom: "2026-12-01", weekdays: [0, 2], assignments: { 0: a.id } });
      await db.insert(sessions).values({ id: crypto.randomUUID(), status: "completed", startedAt: new Date("2026-12-13T12:00:00Z"), timezone: "UTC" });
      const before = await streakNow();
      expect(before.total).toBe(1);
      await deleteTemplate(db, a.id, TODAY);
      expect(await db.select().from(sessions)).toHaveLength(1);
      const after = await streakNow();
      expect(after.longest).toBe(before.longest);
      expect(after.total).toBe(before.total);
    });
  });
});
