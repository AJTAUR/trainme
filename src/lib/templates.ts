import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { withWriteLock } from "@/db/writeLock";
import {
  exerciseBank, scheduleOverrides, scheduleVersions, settings, workoutTemplateItems, workoutTemplates,
  type SetTarget, type TemplateKind, type TrackingType,
} from "@/db/schema";
import { RequestError, hasNul } from "./http";
import { convertWeight, type Unit } from "./units";
import {
  DEFAULT_SECTION, MAX_REPEATS, deriveEquipment, estimateMinutes, normalizeTemplate, setTargetsOf,
  type Equipment, type Section,
} from "./workout/sections";

/**
 * One exercise of a template in the flat list. The section fields are present on every item when
 * the template has real sections and absent when it is one plain list (the original shape).
 */
export type TemplateItem = {
  exerciseId: string;
  trackingType: TrackingType;
  /** Sets per round. */
  sets: number;
  reps?: number;
  weight?: number;
  unit: Unit;
  durationSec?: number;
  section?: string;
  sectionPosition?: number;
  sectionRepeats?: number;
  note?: string;
  /** Per-set targets, only when the sets differ; the fields above then describe the first set. */
  setsDetail?: SetTarget[];
};
/** Fields left undefined keep their stored value on update (older screens send only name and items). */
export type TemplateInput = {
  name: string; kind?: TemplateKind; durationMins?: number | null; notes?: string | null; items: TemplateItem[];
};
export type Template = {
  id: string;
  name: string;
  kind: TemplateKind;
  /** The owner's own number of minutes, or null: show estimatedMinutes. */
  durationMins: number | null;
  estimatedMinutes: number;
  notes: string | null;
  items: TemplateItem[];
  sections: Section[];
  equipment: Equipment[];
};

export class TemplateValidationError extends RequestError {}

export const MAX_TEMPLATE_BYTES = 256 * 1024;

export const TEMPLATE_LIMITS = {
  name: 100, sections: 30, items: 100, setsPerItem: 20, totalSets: 1000, sectionName: 60, note: 500, notes: 2000, minutes: 600,
} as const;
export const TEMPLATE_KINDS: readonly TemplateKind[] = ["main", "extra", "backup"];
const TRACKING: TrackingType[] = ["weighted_reps", "bodyweight_reps", "timed", "distance", "assisted"];
const fail = (msg: string): never => { throw new TemplateValidationError(msg); };
const intIn = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isId = (v: unknown): v is string => typeof v === "string" && v !== "" && !hasNul(v);
/** Half up to 2 decimals on the written number, as numeric(8,2) stores target_weight (1.005 is 1.01). */
const roundWeight = (w: number) => (w < 0.005 ? 0 : Number(`${Math.round(Number(`${w}e2`))}e-2`));
const isUnit = (v: unknown): v is Unit => v === "lb" || v === "kg";

/** Trimmed text, or undefined when absent, null or blank. */
function optionalText(v: unknown, max: number, what: string): string | undefined {
  if (v == null) return undefined;
  if (typeof v !== "string") return fail(`${what} must be text`);
  const text = v.trim();
  if (text.length > max) fail(`${what} is too long (at most ${max} characters)`);
  if (hasNul(text)) fail(`${what} has a character that cannot be saved`);
  return text || undefined;
}

type Numbers = { reps?: number; weight?: number; durationSec?: number };
/** The number rules shared by whole items and single sets. */
function parseNumbers(raw: Record<string, unknown>, n: string): Numbers {
  const out: Numbers = {};
  if (raw.reps != null) {
    if (!intIn(raw.reps, 1, 200)) fail(`${n}: reps must be a whole number from 1 to 200`);
    out.reps = raw.reps as number;
  }
  if (raw.weight != null) {
    if (typeof raw.weight !== "number" || !Number.isFinite(raw.weight) || raw.weight < 0 || raw.weight > 99999) {
      fail(`${n}: weight must be 0 or more`);
    }
    out.weight = roundWeight(raw.weight as number);
  }
  if (raw.durationSec != null) {
    if (!intIn(raw.durationSec, 1, 7200)) fail(`${n}: duration must be 1 to 7200 seconds`);
    out.durationSec = raw.durationSec as number;
  }
  return out;
}

function parseSets(raw: unknown, n: string): SetTarget[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > TEMPLATE_LIMITS.setsPerItem) {
    return fail(`${n}: sets must be a list of 1 to ${TEMPLATE_LIMITS.setsPerItem}`);
  }
  return raw.map((v: unknown, i) => {
    const at = `${n}, set ${i + 1}`;
    if (typeof v !== "object" || v === null) return fail(`${at}: must be an object`);
    const o = v as Record<string, unknown>;
    const { reps, weight, durationSec } = parseNumbers(o, at);
    const set: SetTarget = {};
    if (reps !== undefined) set.reps = reps;
    if (weight !== undefined) {
      if (!isUnit(o.unit)) return fail(`${at}: unit must be lb or kg`);
      set.weight = weight;
      set.unit = o.unit;
    }
    if (durationSec !== undefined) set.durationSec = durationSec;
    return set;
  });
}

/** The tracking type that fits a list of sets when none was given. */
export function trackingFor(sets: SetTarget[]): TrackingType {
  if (sets.every((s) => s.durationSec !== undefined && s.reps === undefined)) return "timed";
  return sets.some((s) => s.weight) ? "weighted_reps" : "bodyweight_reps";
}

function checkSetsFit(sets: SetTarget[], trackingType: TrackingType, n: string) {
  if (trackingType === "timed" && sets.some((s) => s.durationSec === undefined)) fail(`${n}: timed exercises need a duration`);
  if (trackingType === "weighted_reps" || trackingType === "bodyweight_reps") {
    if (sets.some((s) => s.reps === undefined && s.durationSec === undefined)) fail(`${n}: every set needs reps or seconds`);
  }
}

const sameSet = (a: SetTarget, b: SetTarget) =>
  a.reps === b.reps && a.weight === b.weight && a.unit === b.unit && a.durationSec === b.durationSec;

/** The item fields for a list of sets: one shared target when all sets are the same, else also setsDetail. */
function itemTargets(sets: SetTarget[]): Pick<TemplateItem, "sets" | "reps" | "weight" | "unit" | "durationSec" | "setsDetail"> {
  const [first] = sets;
  const out: ReturnType<typeof itemTargets> = { sets: sets.length, unit: first.unit ?? sets.find((s) => s.unit)?.unit ?? "lb" };
  if (first.reps !== undefined) out.reps = first.reps;
  if (first.weight !== undefined) out.weight = first.weight;
  if (first.durationSec !== undefined) out.durationSec = first.durationSec;
  if (!sets.every((s) => sameSet(s, first))) out.setsDetail = sets;
  return out;
}

function parseSectionName(v: unknown, n: string): string {
  return optionalText(v, TEMPLATE_LIMITS.sectionName, `${n}: name`) ?? fail(`${n}: name is required`);
}
function parseRepeats(v: unknown, n: string): number {
  if (!intIn(v, 1, MAX_REPEATS)) fail(`${n}: repeats must be a whole number from 1 to ${MAX_REPEATS}`);
  return v as number;
}

function parseSections(raw: unknown): TemplateItem[] {
  if (!Array.isArray(raw)) return fail("Sections must be a list");
  if (raw.length > TEMPLATE_LIMITS.sections) fail("Too many sections");
  return raw.flatMap((v: unknown, sectionPosition) => {
    const n = `Section ${sectionPosition + 1}`;
    const s = (v ?? {}) as Record<string, unknown>;
    const section = parseSectionName(s.name, n);
    const sectionRepeats = parseRepeats(s.repeats ?? 1, n);
    if (!Array.isArray(s.items) || s.items.length === 0) return fail(`${n}: add at least one exercise`);
    if (s.items.length > TEMPLATE_LIMITS.items) fail("Too many exercises");
    return s.items.map((rawItem: unknown, i): TemplateItem => {
      const at = `${n}, exercise ${i + 1}`;
      const it = (rawItem ?? {}) as Record<string, unknown>;
      if (!isId(it.exerciseId)) fail(`${at}: exercise is required`);
      const sets = parseSets(it.sets, at);
      const trackingType = (it.trackingType ?? trackingFor(sets)) as TrackingType;
      if (!TRACKING.includes(trackingType)) fail(`${at}: invalid tracking type`);
      checkSetsFit(sets, trackingType, at);
      const note = optionalText(it.note, TEMPLATE_LIMITS.note, `${at}: note`);
      return {
        exerciseId: it.exerciseId as string, trackingType, ...itemTargets(sets), section, sectionPosition, sectionRepeats,
        ...(note !== undefined && { note }),
      };
    });
  });
}

/**
 * Per-set targets of a flat item. Older screens edit only the single target and the set count, so
 * the detail follows them: another count extends or cuts it, another target replaces it.
 */
function reconcileDetail(item: TemplateItem, raw: unknown, n: string): SetTarget[] | undefined {
  if (raw == null) return undefined;
  const detail = parseSets(raw, n);
  const [first] = detail;
  if (first.reps !== item.reps || first.weight !== item.weight || first.durationSec !== item.durationSec) return undefined;
  const sets = Array.from({ length: item.sets }, (_, i) => detail[Math.min(i, detail.length - 1)]);
  checkSetsFit(sets, item.trackingType, n);
  return sets.every((s) => sameSet(s, first)) ? undefined : sets;
}

function parseFlatItems(raw: unknown[]): TemplateItem[] {
  const items = raw.map((rawItem, i): TemplateItem => {
    const n = `Exercise ${i + 1}`;
    const it = (rawItem ?? {}) as Record<string, unknown>;
    if (!isId(it.exerciseId)) fail(`${n}: exercise is required`);
    if (!TRACKING.includes(it.trackingType as TrackingType)) fail(`${n}: invalid tracking type`);
    if (!intIn(it.sets, 1, TEMPLATE_LIMITS.setsPerItem)) fail(`${n}: sets must be a whole number from 1 to 20`);
    if (!isUnit(it.unit)) fail(`${n}: unit must be lb or kg`);
    const item: TemplateItem = {
      exerciseId: it.exerciseId as string,
      trackingType: it.trackingType as TrackingType,
      sets: it.sets as number,
      ...parseNumbers(it, n),
      unit: it.unit as Unit,
    };
    const setsDetail = reconcileDetail(item, it.setsDetail, n);
    if (setsDetail) item.setsDetail = setsDetail;
    if (item.trackingType === "timed" && item.durationSec === undefined) fail(`${n}: timed exercises need a duration`);
    if (item.trackingType === "weighted_reps" && item.reps === undefined && !(it.setsDetail != null && item.durationSec !== undefined)) {
      fail(`${n}: reps are required`);
    }
    const note = optionalText(it.note, TEMPLATE_LIMITS.note, `${n}: note`);
    if (note !== undefined) item.note = note;
    if (it.sectionPosition != null) {
      if (!intIn(it.sectionPosition, 0, 1000)) fail(`${n}: invalid section position`);
      item.sectionPosition = it.sectionPosition as number;
      item.section = parseSectionName(it.section ?? DEFAULT_SECTION, n);
      item.sectionRepeats = parseRepeats(it.sectionRepeats ?? 1, n);
    }
    return item;
  });
  return placeInSections(items);
}

/** Sectioned flat items in play order: sections numbered from 0, each with one name and repeat count. */
function placeInSections(items: TemplateItem[]): TemplateItem[] {
  const firstPlaced = items.find((i) => i.sectionPosition !== undefined);
  if (!firstPlaced) return items;
  // An item added by a screen that knows no sections joins the item before it.
  let previous = firstPlaced;
  const placed = items.map((item) => {
    if (item.sectionPosition === undefined) {
      const { section, sectionPosition, sectionRepeats } = previous;
      return { ...item, section, sectionPosition, sectionRepeats };
    }
    previous = item;
    return item;
  });
  const groups = new Map<number, TemplateItem[]>();
  for (const item of placed) groups.set(item.sectionPosition!, [...(groups.get(item.sectionPosition!) ?? []), item]);
  return [...groups].sort(([a], [b]) => a - b).flatMap(([, group], sectionPosition) =>
    group.map((item) => ({ ...item, section: group[0].section, sectionRepeats: group[0].sectionRepeats, sectionPosition })));
}

/**
 * Validates untrusted input; throws TemplateValidationError with a user-facing message. Accepts
 * `sections` (the current shape; wins when both are sent) or the flat `items` list.
 */
export function parseTemplateInput(input: unknown): TemplateInput {
  const body = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) fail("Name is required");
  if (name.length > TEMPLATE_LIMITS.name) fail("Name is too long");
  if (hasNul(name)) fail("Name has a character that cannot be saved");

  let items: TemplateItem[];
  if (body.sections !== undefined) items = parseSections(body.sections);
  else {
    if (!Array.isArray(body.items)) return fail("Items must be a list");
    if (body.items.length > TEMPLATE_LIMITS.items) fail("Too many exercises");
    items = parseFlatItems(body.items);
  }
  if (items.length > TEMPLATE_LIMITS.items) fail("Too many exercises");
  const sectioned = items.some((i) => i.sectionPosition !== undefined);
  if (sectioned && items.reduce((sum, i) => sum + i.sets * (i.sectionRepeats ?? 1), 0) > TEMPLATE_LIMITS.totalSets) fail("Too many sets");

  const out: TemplateInput = { name, items };
  if (body.kind !== undefined) {
    if (!TEMPLATE_KINDS.includes(body.kind as TemplateKind)) fail("Kind must be main, extra or backup");
    out.kind = body.kind as TemplateKind;
  }
  if (body.durationMins !== undefined) {
    if (body.durationMins !== null && !intIn(body.durationMins, 1, TEMPLATE_LIMITS.minutes)) {
      fail(`Minutes must be a whole number from 1 to ${TEMPLATE_LIMITS.minutes}`);
    }
    out.durationMins = body.durationMins as number | null;
  }
  if (body.notes !== undefined) out.notes = optionalText(body.notes, TEMPLATE_LIMITS.notes, "Notes") ?? null;
  return out;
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
    section: it.section ?? DEFAULT_SECTION,
    sectionPosition: it.sectionPosition ?? 0,
    sectionRepeats: it.sectionRepeats ?? 1,
    note: it.note ?? null,
    setsDetail: it.setsDetail ?? null,
  }));

type ItemRow = typeof workoutTemplateItems.$inferSelect;
function toItem(r: ItemRow, sectioned: boolean): TemplateItem {
  const item: TemplateItem = { exerciseId: r.exerciseId, trackingType: r.trackingType, sets: r.targetSets, unit: r.unit };
  if (r.targetReps !== null) item.reps = r.targetReps;
  if (r.targetWeight !== null) item.weight = r.targetWeight;
  if (r.durationSec !== null) item.durationSec = r.durationSec;
  if (r.note !== null) item.note = r.note;
  if (r.setsDetail?.length) item.setsDetail = r.setsDetail;
  if (sectioned) {
    item.section = r.section;
    item.sectionPosition = r.sectionPosition;
    item.sectionRepeats = r.sectionRepeats;
  }
  return item;
}

const isPlain = (r: ItemRow) => r.section === DEFAULT_SECTION && r.sectionPosition === 0 && r.sectionRepeats === 1;

async function loadTemplates(db: Db, id?: string): Promise<Template[]> {
  const templates = await db.select().from(workoutTemplates)
    .where(id === undefined ? undefined : eq(workoutTemplates.id, id))
    .orderBy(asc(workoutTemplates.createdAt), asc(workoutTemplates.id));
  if (!templates.length) return [];
  const rows = await db.select().from(workoutTemplateItems)
    .where(id === undefined ? undefined : eq(workoutTemplateItems.templateId, id))
    .orderBy(asc(workoutTemplateItems.position));
  const ids = [...new Set(rows.map((r) => r.exerciseId))];
  const bank = ids.length
    ? await db.select({ id: exerciseBank.id, name: exerciseBank.name, equipment: exerciseBank.equipment }).from(exerciseBank).where(inArray(exerciseBank.id, ids))
    : [];
  const exercises = new Map(bank.map((e) => [e.id, e]));
  const [prefs] = await db.select({ units: settings.units, restSec: settings.restDefaultSec }).from(settings).limit(1);

  return templates.map((t) => {
    const mine = rows.filter((r) => r.templateId === t.id);
    const sectioned = !mine.every(isPlain);
    const items = mine.map((r) => toItem(r, sectioned));
    const sections = normalizeTemplate({ items });
    for (const s of sections) for (const item of s.items) item.name = exercises.get(item.exerciseId)?.name ?? item.exerciseId;
    return {
      id: t.id, name: t.name, kind: t.kind, durationMins: t.durationMins, notes: t.notes,
      estimatedMinutes: estimateMinutes(sections, prefs?.restSec ?? 60),
      items, sections,
      equipment: deriveEquipment(items.map((i) => ({
        name: exercises.get(i.exerciseId)?.name ?? i.exerciseId, equipment: exercises.get(i.exerciseId)?.equipment ?? null,
        trackingType: i.trackingType, sets: setTargetsOf(i),
      })), prefs?.units),
    };
  });
}

export async function listTemplates(db: Db): Promise<Template[]> {
  return loadTemplates(db);
}

export async function getTemplate(db: Db, id: string): Promise<Template | null> {
  return (await loadTemplates(db, id))[0] ?? null;
}

/**
 * Writes are single statements (a data-modifying WITH), so they are all-or-nothing on every
 * driver: neon-http has no transactions.
 */
export async function createTemplate(db: Db, input: unknown): Promise<Template> {
  const { items, ...fields } = parseTemplateInput(input);
  await assertExercisesExist(db, items);
  const id = crypto.randomUUID();
  // Not now(), which stands still in a transaction: workouts of one import keep their order.
  const insert = db.insert(workoutTemplates).values({ id, ...fields, createdAt: sql`clock_timestamp()` });
  if (items.length) {
    const created = db.$with("created").as(insert.returning({ id: workoutTemplates.id }));
    await db.with(created).insert(workoutTemplateItems).values(toRows(id, items));
  } else await insert;
  return (await getTemplate(db, id))!;
}

/**
 * Replaces the items and the given fields. Returns null if the template is missing. One transaction
 * under the write lock with the template row locked, so two saves (or a save and an import) never mix.
 */
export async function updateTemplate(db: Db, id: string, input: unknown): Promise<Template | null> {
  const { items, ...fields } = parseTemplateInput(input);
  return withWriteLock(db, async (tx) => {
    await assertExercisesExist(tx, items);
    const [existing] = await tx.select({ id: workoutTemplates.id }).from(workoutTemplates).where(eq(workoutTemplates.id, id)).for("update");
    if (!existing) return null;
    // Still a single statement: that is what makes it all-or-nothing where there are no transactions.
    const removed = tx.$with("removed").as(
      tx.delete(workoutTemplateItems).where(eq(workoutTemplateItems.templateId, id)).returning({ id: workoutTemplateItems.id }),
    );
    const values = { ...fields, updatedAt: new Date() };
    if (items.length) {
      const updated = tx.$with("updated").as(
        tx.update(workoutTemplates).set(values).where(eq(workoutTemplates.id, id)).returning({ id: workoutTemplates.id }),
      );
      await tx.with(removed, updated).insert(workoutTemplateItems).values(toRows(id, items));
    } else {
      await tx.with(removed).update(workoutTemplates).set(values).where(eq(workoutTemplates.id, id));
    }
    return getTemplate(tx, id);
  });
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Deletes a workout and takes it out of the plan. Every weekday that had it becomes a rest day
 * from `today` on (a version that started earlier is never edited: a new version starts today, so
 * past days and the streak stay as they were), and overrides from today on that point to it are
 * removed. Sessions snapshot their exercises, so history is untouched. Returns the weekdays it was
 * removed from, or null if the workout does not exist. Writes run in this order (plan, overrides,
 * workout) because neon-http has no transactions: a failure in between leaves the workout still there.
 */
export async function deleteTemplate(db: Db, id: string, today: string): Promise<{ removedFromPlan: string[] } | null> {
  const [existing] = await db.select({ id: workoutTemplates.id }).from(workoutTemplates).where(eq(workoutTemplates.id, id));
  if (!existing) return null;
  const versions = await db.select().from(scheduleVersions).orderBy(asc(scheduleVersions.effectiveFrom));
  const current = versions.filter((v) => v.effectiveFrom <= today).at(-1);
  const removed = new Set<number>();
  for (const v of versions) {
    const hit = Object.entries(v.assignments).filter(([, templateId]) => templateId === id).map(([day]) => Number(day));
    if (!hit.length) continue;
    const values = {
      weekdays: v.weekdays.filter((d) => !hit.includes(d)),
      assignments: Object.fromEntries(Object.entries(v.assignments).filter(([, templateId]) => templateId !== id)),
    };
    if (v.id === current?.id && v.effectiveFrom < today) {
      hit.forEach((d) => removed.add(d));
      await db.insert(scheduleVersions).values({ effectiveFrom: today, ...values });
    } else if (v.effectiveFrom >= today || v.id === current?.id) {
      hit.forEach((d) => removed.add(d));
      await db.update(scheduleVersions).set(values).where(eq(scheduleVersions.id, v.id));
    } else {
      // An old version: only forget the id, the days it scheduled stay scheduled in the past.
      await db.update(scheduleVersions).set({ assignments: values.assignments }).where(eq(scheduleVersions.id, v.id));
    }
  }
  await db.delete(scheduleOverrides).where(and(eq(scheduleOverrides.templateId, id), gte(scheduleOverrides.date, today)));
  await db.delete(workoutTemplates).where(eq(workoutTemplates.id, id));
  return { removedFromPlan: [...removed].sort((a, b) => a - b).map((d) => DAY_NAMES[d]) };
}

const convertSet = (s: SetTarget, to: Unit): SetTarget =>
  (s.weight === undefined || s.unit === undefined ? s : { ...s, weight: convertWeight(s.weight, s.unit, to), unit: to });

/** Converts template weights only; session history is never touched. Returns how many templates changed. */
export async function convertTemplatesUnit(db: Db, to: Unit): Promise<number> {
  const rows = await db.select().from(workoutTemplateItems);
  const changed = new Set<string>();
  for (const r of rows) {
    if (r.unit === to && !r.setsDetail?.some((s) => s.unit !== undefined && s.unit !== to)) continue;
    const targetWeight = r.targetWeight === null ? null : convertWeight(r.targetWeight, r.unit, to);
    const setsDetail = r.setsDetail?.map((s) => convertSet(s, to)) ?? null;
    await db.update(workoutTemplateItems).set({ targetWeight, unit: to, setsDetail }).where(eq(workoutTemplateItems.id, r.id));
    changed.add(r.templateId);
  }
  return changed.size;
}
