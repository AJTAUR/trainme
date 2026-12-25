import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";
import { MAX_EXERCISE_NAME, cleanExerciseName, createCustomExercise, customExerciseId } from "./customExercise";
import { matchExercise, normalizeName } from "./exerciseMatch";
import type { OwnerContext } from "./home/ownerContext";
import { setAssignments } from "./home/scheduleApi";
import { RequestError } from "./http";
import { getSettings, parseGoal, updateSettings } from "./settingsApi";
import { createTemplate, listTemplates, parseTemplateInput, updateTemplate } from "./templates";

/**
 * Imports whole workouts by name (POST /api/templates/import). Everything is validated before the
 * first write, and each step can be repeated: running the same import again repairs a failure
 * halfway and never duplicates anything.
 */
export const MAX_IMPORT_BYTES = 512 * 1024;
export const MAX_IMPORT_WORKOUTS = 50;

export type ExerciseReport = {
  /** The name as written in the import. */
  given: string;
  /** The library exercise used, or the new custom exercise's name. */
  matched: string;
  exerciseId: string;
  /** 1 = same name, below 1 = close enough, 0 = no match. */
  score: number;
  createdCustom: boolean;
};
export type ImportReport = {
  dryRun: boolean;
  /** `id` is null in a dry run for a workout that does not exist yet. */
  workouts: { name: string; id: string | null; action: "created" | "updated"; sections: number; exercises: number }[];
  exercises: ExerciseReport[];
  plan: { weekdays: number[]; assignments: Record<string, string> } | null;
  goal: string | null;
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
/** Workouts are the same when their names differ only in letter case or spacing. */
const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** A template payload whose exerciseId still holds the given exercise name. */
type Draft = { name: string; kind?: unknown; durationMins?: unknown; notes?: unknown; sections: { name: unknown; repeats?: unknown; items: Obj[] }[] };

function parseWorkout(raw: unknown, defaultUnit: string): Draft {
  if (!isObj(raw) || typeof raw.name !== "string" || !raw.name.trim()) throw new RequestError("Every workout needs a name");
  const name = raw.name.trim();
  const invalid = (what: string) => new RequestError(`${name.slice(0, 100)}: ${what}`);
  if (!Array.isArray(raw.sections) || !raw.sections.length) throw invalid("add at least one section");
  const sections = raw.sections.map((s: unknown) => {
    if (!isObj(s) || !Array.isArray(s.items)) throw invalid("every section needs a list of items");
    return { name: s.name, repeats: s.repeats, items: s.items.map((item: unknown) => {
      const exercise = isObj(item) && typeof item.exercise === "string" ? cleanExerciseName(item.exercise) : "";
      if (!isObj(item) || !exercise) throw invalid("every item needs an exercise name");
      if (exercise.length > MAX_EXERCISE_NAME) throw invalid(`exercise names can have at most ${MAX_EXERCISE_NAME} characters`);
      const sets = Array.isArray(item.sets)
        ? item.sets.map((set: unknown) => (isObj(set)
          ? { reps: set.reps, weight: set.weight, unit: set.unit ?? defaultUnit, durationSec: set.seconds }
          : set))
        : item.sets;
      return { exerciseId: exercise, note: item.note, sets };
    }) };
  });
  const draft: Draft = { name, kind: raw.kind, durationMins: raw.durationMins, notes: raw.notes, sections };
  try {
    parseTemplateInput(draft);
  } catch (e) {
    throw e instanceof RequestError ? invalid(e.message) : e;
  }
  return draft;
}

function parsePlan(raw: unknown): { assignments: [day: string, name: string][] | null; goal: string | null } {
  if (raw == null) return { assignments: null, goal: null };
  if (!isObj(raw)) throw new RequestError("plan must be an object");
  const goal = parseGoal(raw.goal);
  if (raw.assignments == null) return { assignments: null, goal };
  const entries = isObj(raw.assignments) ? Object.entries(raw.assignments) : [];
  if (!entries.length) throw new RequestError("plan.assignments must name at least one weekday");
  return { goal, assignments: entries.map(([day, name]) => {
    if (!/^[0-6]$/.test(day)) throw new RequestError("plan.assignments: weekdays go from 0 (Sunday) to 6 (Saturday)");
    if (typeof name !== "string") throw new RequestError("plan.assignments: use the workout's name");
    return [day, name];
  }) };
}

/** One entry per distinct exercise name, matched against the library. */
async function resolveExercises(db: Db, drafts: Draft[]): Promise<Map<string, ExerciseReport>> {
  const bank = await db.select({ id: exerciseBank.id, name: exerciseBank.name, equipment: exerciseBank.equipment }).from(exerciseBank);
  const byKey = new Map<string, ExerciseReport>();
  for (const given of drafts.flatMap((d) => d.sections.flatMap((s) => s.items.map((i) => i.exerciseId as string)))) {
    const key = exerciseKey(given);
    if (byKey.has(key)) continue;
    const match = matchExercise(given, bank);
    byKey.set(key, match
      ? { given, matched: match.entry.name, exerciseId: match.entry.id, score: match.score, createdCustom: false }
      : { given, matched: given, exerciseId: customExerciseId(given), score: 0, createdCustom: true });
  }
  return byKey;
}
const exerciseKey = (given: string) => normalizeName(given) || given.toLowerCase();

export async function importWorkouts(db: Db, body: unknown, ctx: OwnerContext, dryRun: boolean): Promise<ImportReport> {
  if (!isObj(body) || !Array.isArray(body.workouts) || !body.workouts.length) throw new RequestError("workouts must be a non-empty list");
  if (body.workouts.length > MAX_IMPORT_WORKOUTS) throw new RequestError(`At most ${MAX_IMPORT_WORKOUTS} workouts at a time`);
  const { units } = await getSettings(db);
  const drafts = body.workouts.map((w) => parseWorkout(w, units));
  const plan = parsePlan(body.plan);

  const saved = new Map<string, { id: string | null; name: string }>();
  // Oldest first in the list, so the oldest wins if two saved workouts share a name.
  for (const t of (await listTemplates(db)).reverse()) saved.set(nameKey(t.name), { id: t.id, name: t.name });
  const imported = new Set<string>();
  for (const d of drafts) {
    const key = nameKey(d.name);
    if (imported.has(key)) throw new RequestError(`${d.name}: the workout is in the list twice`);
    imported.add(key);
    saved.set(key, { id: saved.get(key)?.id ?? null, name: d.name });
  }
  const planned = plan.assignments?.map(([day, name]) => {
    const workout = saved.get(nameKey(name));
    if (!workout) throw new RequestError(`plan.assignments: there is no workout called ${name.slice(0, 100)}`);
    return { day, key: nameKey(name), name: workout.name };
  });
  const exercises = await resolveExercises(db, drafts);

  const report: ImportReport = {
    dryRun,
    workouts: drafts.map((d) => {
      const id = saved.get(nameKey(d.name))!.id;
      return { name: d.name, id, action: id ? "updated" : "created", sections: d.sections.length, exercises: d.sections.reduce((n, s) => n + s.items.length, 0) };
    }),
    exercises: [...exercises.values()],
    plan: planned ? {
      weekdays: planned.map((p) => Number(p.day)).sort((a, b) => a - b),
      assignments: Object.fromEntries(planned.map((p) => [p.day, p.name])),
    } : null,
    goal: plan.goal,
  };
  if (dryRun) return report;

  for (const e of exercises.values()) {
    if (e.createdCustom) e.exerciseId = (await createCustomExercise(db, { name: e.given })).id;
  }
  for (const [i, d] of drafts.entries()) {
    const input = { ...d, sections: d.sections.map((s) => ({
      ...s, items: s.items.map((item) => ({ ...item, exerciseId: exercises.get(exerciseKey(item.exerciseId as string))!.exerciseId })),
    })) };
    const entry = report.workouts[i];
    const template = (entry.id && (await updateTemplate(db, entry.id, input))) || (await createTemplate(db, input));
    entry.id = template.id;
    saved.set(nameKey(d.name), { id: template.id, name: d.name });
  }
  if (planned && report.plan) {
    // A plan describes the whole week: its days are the workout days from now on.
    const assignments = Object.fromEntries(planned.map((p) => [p.day, saved.get(p.key)!.id]));
    await setAssignments(db, { weekdays: report.plan.weekdays, assignments }, ctx);
  }
  if (plan.goal) await updateSettings(db, { goal: plan.goal });
  return report;
}
