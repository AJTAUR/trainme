import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { exerciseBank, workoutTemplateItems, workoutTemplates, type SetTarget, type TrackingType } from "@/db/schema";
import { convertWeight, type Unit } from "./units";

export type TemplateItem = {
  exerciseId: string;
  trackingType: TrackingType;
  sets: number;
  reps?: number;
  weight?: number;
  unit: Unit;
  durationSec?: number;
  section?: string;
  sectionPosition?: number;
  sectionRepeats?: number;
  note?: string;
  setsDetail?: SetTarget[];
};
export type TemplateInput = { name: string; items: TemplateItem[] };
export type Template = { id: string; name: string; items: TemplateItem[] };

export class TemplateValidationError extends Error {}

const TRACKING: TrackingType[] = ["weighted_reps", "bodyweight_reps", "timed", "distance", "assisted"];
const fail = (msg: string): never => { throw new TemplateValidationError(msg); };
const intIn = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Validates untrusted input; throws TemplateValidationError with a user-facing message. */
export function parseTemplateInput(input: unknown): TemplateInput {
  const body = (input ?? {}) as { name?: unknown; items?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) fail("Name is required");
  if (name.length > 100) fail("Name is too long");
  if (!Array.isArray(body.items)) return fail("Items must be a list");
  if (body.items.length > 100) fail("Too many exercises");
  const items = body.items.map((raw, i): TemplateItem => {
    const n = `Exercise ${i + 1}`;
    const it = (raw ?? {}) as Record<string, unknown>;
    if (typeof it.exerciseId !== "string" || !it.exerciseId) fail(`${n}: exercise is required`);
    if (!TRACKING.includes(it.trackingType as TrackingType)) fail(`${n}: invalid tracking type`);
    if (!intIn(it.sets, 1, 20)) fail(`${n}: sets must be a whole number from 1 to 20`);
    if (it.unit !== "lb" && it.unit !== "kg") fail(`${n}: unit must be lb or kg`);
    const item: TemplateItem = {
      exerciseId: it.exerciseId as string,
      trackingType: it.trackingType as TrackingType,
      sets: it.sets as number,
      unit: it.unit as Unit,
    };
    if (it.reps != null) {
      if (!intIn(it.reps, 1, 200)) fail(`${n}: reps must be a whole number from 1 to 200`);
      item.reps = it.reps as number;
    }
    if (it.weight != null) {
      if (typeof it.weight !== "number" || !Number.isFinite(it.weight) || it.weight < 0 || it.weight > 99999) {
        fail(`${n}: weight must be 0 or more`);
      }
      item.weight = it.weight as number;
    }
    if (it.durationSec != null) {
      if (!intIn(it.durationSec, 1, 7200)) fail(`${n}: duration must be 1 to 7200 seconds`);
      item.durationSec = it.durationSec as number;
    }
    if (item.trackingType === "timed" && item.durationSec === undefined) fail(`${n}: timed exercises need a duration`);
    if (item.trackingType === "weighted_reps" && item.reps === undefined) fail(`${n}: reps are required`);
    return item;
  });
  return { name, items };
}

async function assertExercisesExist(db: Db, items: TemplateItem[]) {
  const ids = [...new Set(items.map((i) => i.exerciseId))];
  if (!ids.length) return;
  const found = await db.select({ id: exerciseBank.id }).from(exerciseBank).where(inArray(exerciseBank.id, ids));
  if (found.length !== ids.length) fail("Unknown exercise in template");
}

const toRows = (templateId: string, items: TemplateItem[]) =>
  items.map((it, position) => ({
    templateId,
    position,
    exerciseId: it.exerciseId,
    trackingType: it.trackingType,
    targetSets: it.sets,
    targetReps: it.reps ?? null,
    targetWeight: it.weight ?? null,
    unit: it.unit,
    durationSec: it.durationSec ?? null,
  }));

type ItemRow = typeof workoutTemplateItems.$inferSelect;
function toItem(r: ItemRow): TemplateItem {
  const item: TemplateItem = { exerciseId: r.exerciseId, trackingType: r.trackingType, sets: r.targetSets, unit: r.unit };
  if (r.targetReps !== null) item.reps = r.targetReps;
  if (r.targetWeight !== null) item.weight = r.targetWeight;
  if (r.durationSec !== null) item.durationSec = r.durationSec;
  return item;
}

export async function listTemplates(db: Db): Promise<Template[]> {
  const templates = await db.select().from(workoutTemplates).orderBy(asc(workoutTemplates.createdAt), asc(workoutTemplates.id));
  const rows = await db.select().from(workoutTemplateItems).orderBy(asc(workoutTemplateItems.position));
  return templates.map((t) => ({
    id: t.id,
    name: t.name,
    items: rows.filter((r) => r.templateId === t.id).map(toItem),
  }));
}

export async function createTemplate(db: Db, input: unknown): Promise<Template> {
  const { name, items } = parseTemplateInput(input);
  await assertExercisesExist(db, items);
  // No db.transaction (neon-http): template row first, then items; roll back by hand on failure.
  const [t] = await db.insert(workoutTemplates).values({ name }).returning();
  try {
    if (items.length) await db.insert(workoutTemplateItems).values(toRows(t.id, items));
  } catch (e) {
    await db.delete(workoutTemplates).where(eq(workoutTemplates.id, t.id));
    throw e;
  }
  return { id: t.id, name, items };
}

/**
 * Replaces name and items. No transaction available, so order is: insert new items after the old
 * ones, delete the old rows, then renumber. A failure leaves the old items or old+new, never none.
 * Returns null if the template is missing.
 */
export async function updateTemplate(db: Db, id: string, input: unknown): Promise<Template | null> {
  const { name, items } = parseTemplateInput(input);
  await assertExercisesExist(db, items);
  const [t] = await db.update(workoutTemplates).set({ name, updatedAt: new Date() }).where(eq(workoutTemplates.id, id)).returning();
  if (!t) return null;
  const old = await db.select({ id: workoutTemplateItems.id, position: workoutTemplateItems.position })
    .from(workoutTemplateItems).where(eq(workoutTemplateItems.templateId, id));
  const offset = old.reduce((m, r) => Math.max(m, r.position), -1) + 1;
  let fresh: { id: string }[] = [];
  if (items.length) {
    fresh = await db.insert(workoutTemplateItems)
      .values(toRows(id, items).map((r) => ({ ...r, position: r.position + offset })))
      .returning({ id: workoutTemplateItems.id });
  }
  if (old.length) await db.delete(workoutTemplateItems).where(inArray(workoutTemplateItems.id, old.map((r) => r.id)));
  try {
    for (const [i, r] of fresh.entries()) {
      await db.update(workoutTemplateItems).set({ position: i }).where(eq(workoutTemplateItems.id, r.id));
    }
  } catch {
    // Non-fatal: relative order is already correct.
  }
  return { id, name, items };
}

export async function deleteTemplate(db: Db, id: string): Promise<boolean> {
  const rows = await db.delete(workoutTemplates).where(eq(workoutTemplates.id, id)).returning({ id: workoutTemplates.id });
  return rows.length > 0;
}

/** Converts template weights only; session history is never touched. Returns how many templates changed. */
export async function convertTemplatesUnit(db: Db, to: Unit): Promise<number> {
  const rows = await db.select().from(workoutTemplateItems);
  const changed = new Set<string>();
  for (const r of rows) {
    if (r.unit === to) continue;
    const targetWeight = r.targetWeight === null ? null : convertWeight(r.targetWeight, r.unit, to);
    await db.update(workoutTemplateItems).set({ targetWeight, unit: to }).where(eq(workoutTemplateItems.id, r.id));
    changed.add(r.templateId);
  }
  return changed.size;
}
