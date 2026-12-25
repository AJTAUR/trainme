// @vitest-environment node
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { scheduleOverrides, scheduleVersions, settings, workoutTemplateItems, workoutTemplates } from "./schema";
import { createOldTestDb, migrateTestDb } from "./testDb";

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const U = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

it("0006 keeps every existing row and gives the new columns working defaults", async () => {
  const db = await createOldTestDb();
  await db.execute(sql.raw(`insert into users (id, email, password_hash) values ('${U}', 'o@example.com', 'x')`));
  await db.execute(sql.raw(`insert into settings (user_id, units) values ('${U}', 'kg')`));
  await db.execute(sql.raw(`insert into exercise_bank (id, name) values ('row', 'Row')`));
  await db.execute(sql.raw(`insert into workout_templates (id, name) values ('${T}', 'Old day')`));
  await db.execute(sql.raw(`insert into workout_template_items (template_id, exercise_id, position, target_sets, target_reps, target_weight) values ('${T}', 'row', 0, 4, 8, 22.5)`));
  await db.execute(sql.raw(`insert into schedule_versions (effective_from, weekdays) values ('2026-12-01', '{1,3}')`));
  await db.execute(sql.raw(`insert into schedule_overrides (date, scheduled) values ('2026-12-20', true)`));

  await migrateTestDb(db);
  await migrateTestDb(db); // applying again is a no-op

  expect(await db.select().from(settings)).toEqual([expect.objectContaining({ units: "kg", goal: null })]);
  expect(await db.select().from(workoutTemplates)).toEqual([
    expect.objectContaining({ id: T, name: "Old day", kind: "main", durationMins: null, notes: null }),
  ]);
  expect(await db.select().from(workoutTemplateItems)).toEqual([expect.objectContaining({
    targetSets: 4, targetReps: 8, targetWeight: 22.5,
    section: "Workout", sectionPosition: 0, sectionRepeats: 1, note: null, setsDetail: null,
  })]);
  expect(await db.select().from(scheduleVersions)).toEqual([expect.objectContaining({ weekdays: [1, 3], assignments: {} })]);
  expect(await db.select().from(scheduleOverrides)).toEqual([expect.objectContaining({ date: "2026-12-20", scheduled: true, templateId: null })]);
}, 20_000);

it("the database itself refuses an unknown kind and repeats outside 1..20", async () => {
  const db = await createOldTestDb();
  await migrateTestDb(db);
  await expect(db.insert(workoutTemplates).values({ name: "x", kind: "other" as never })).rejects.toThrow();
  await db.insert(workoutTemplates).values({ id: T, name: "x" });
  await db.execute(sql.raw(`insert into exercise_bank (id, name) values ('row', 'Row')`));
  for (const sectionRepeats of [0, 21]) {
    await expect(db.insert(workoutTemplateItems).values({ templateId: T, exerciseId: "row", position: 0, sectionRepeats })).rejects.toThrow();
  }
}, 20_000);
