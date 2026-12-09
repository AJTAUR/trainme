// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { workoutTemplateItems, exerciseBank, sessionExercises, sessionSets, sessions } from "@/db/schema";
import {
  TemplateValidationError, convertTemplatesUnit, createTemplate, deleteTemplate,
  listTemplates, updateTemplate, type TemplateItem,
} from "./templates";

let db: Db;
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

  it("failed item insert during PUT leaves the old items in place", async () => {
    const t = await createTemplate(db, { name: "Day A", items: [squat, plank] });
    const failing = new Proxy(db, {
      get(target, prop) {
        if (prop === "insert") {
          return (table: unknown) => {
            if (table === workoutTemplateItems) throw new Error("boom");
            return target.insert(table as never);
          };
        }
        const v = Reflect.get(target, prop);
        return typeof v === "function" ? v.bind(target) : v;
      },
    }) as Db;
    await expect(updateTemplate(failing, t.id, { name: "Day B", items: [pushup] })).rejects.toThrow("boom");
    expect((await listTemplates(db))[0].items).toEqual([squat, plank]);
  });

  it("update of a missing template returns null", async () => {
    expect(await updateTemplate(db, "00000000-0000-4000-8000-000000000000", { name: "x", items: [squat] })).toBeNull();
  });

  it("DELETE removes template and items", async () => {
    const t = await createTemplate(db, { name: "Day A", items: [squat, plank] });
    expect(await deleteTemplate(db, t.id)).toBe(true);
    expect(await listTemplates(db)).toEqual([]);
    const { workoutTemplateItems } = await import("@/db/schema");
    expect(await db.select().from(workoutTemplateItems)).toEqual([]);
    expect(await deleteTemplate(db, t.id)).toBe(false);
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
