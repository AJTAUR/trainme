import type { Db } from "@/db/client";
import { exerciseBank, settings, type WeekdayAssignments } from "@/db/schema";
import { withWriteLock } from "@/db/writeLock";
import { MAX_EXERCISE_NAME, cleanExerciseName, createCustomExercise, customExerciseId } from "./customExercise";
import { CUSTOM_PREFIX, createMatcher, normalizeName, type MatchReason } from "./exerciseMatch";
import type { OwnerContext } from "./home/ownerContext";
import { currentVersion, setAssignments } from "./home/scheduleApi";
import { RequestError, hasNul } from "./http";
import { parseGoal, updateSettings } from "./settingsApi";
import { createTemplate, listTemplates, parseTemplateInput, updateTemplate } from "./templates";

/**
 * Imports whole workouts by name (POST /api/templates/import) in one transaction: everything is
 * saved or nothing. Running the same import again, even at the same moment, never duplicates
 * anything. Without transactions (neon-http) running it again repairs a failure halfway.
 */
export const MAX_IMPORT_BYTES = 512 * 1024;
export const MAX_IMPORT_WORKOUTS = 50;
export const MAX_IMPORT_NAMES = 300;

export type ExerciseReport = {
  /** The name as written in the import. */
  given: string;
  /** The library exercise used, or the custom exercise's name. */
  matched: string;
  exerciseId: string;
  /** 1 = same name or chosen by hand, below 1 = close enough, 0 = no match. */
  score: number;
  /** no-match: a custom exercise with the given name. chosen-*: the item's `exerciseId` or `custom: true`. */
  reason: MatchReason | "no-match" | "chosen-id" | "chosen-custom";
  /** Anything that is neither the same name nor chosen by hand. Correct it with `exerciseId` or `custom: true`. */
  needsReview: boolean;
  createdCustom: boolean;
};
export type PlanReport = {
  replace: boolean;
  /** The whole week as it is after the import: the workout days, and the workout's name on those that have one. */
  weekdays: number[];
  assignments: Record<string, string>;
  addedWeekdays: number[];
  /** Days that stop being workout days (only with `plan.replace`). */
  removedWeekdays: number[];
  /** Days whose workout is another than before; null: none in particular. */
  changed: { weekday: number; from: string | null; to: string | null }[];
};
export type ImportReport = {
  dryRun: boolean;
  /** `id` is null in a dry run for a workout that does not exist yet. */
  workouts: { name: string; id: string | null; action: "created" | "updated"; sections: number; exercises: number }[];
  exercises: ExerciseReport[];
  plan: PlanReport | null;
  goal: string | null;
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
/** Workouts are the same when their names differ only in letter case or spacing. */
const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** What an item asks for: a name to look up, or the owner's own decision for it. */
type Wanted = { given: string; exerciseId?: string; custom: boolean };
/** Items that want the same exercise share one report line. Overrides hold only for the item they are on. */
const wantedKey = (w: Wanted) =>
  JSON.stringify(w.exerciseId ? ["id", w.exerciseId, nameKey(w.given)] : [w.custom ? "custom" : "name", w.custom ? nameKey(w.given) : normalizeName(w.given) || nameKey(w.given)]);

/** A template payload whose items hold the wanted exercise next to a stand-in exerciseId. */
type Draft = { name: string; kind?: unknown; durationMins?: unknown; notes?: unknown; sections: { name: unknown; repeats?: unknown; items: (Obj & { wanted: Wanted })[] }[] };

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
      if (hasNul(exercise)) throw invalid("an exercise name has a character that cannot be saved");
      const { exerciseId, custom } = item;
      if (exerciseId != null && (typeof exerciseId !== "string" || !exerciseId || hasNul(exerciseId))) throw invalid(`${exercise}: exerciseId must be an exercise id`);
      if (custom != null && typeof custom !== "boolean") throw invalid(`${exercise}: custom must be true or false`);
      if (exerciseId != null && custom) throw invalid(`${exercise}: use either exerciseId or custom, not both`);
      const sets = Array.isArray(item.sets)
        ? item.sets.map((set: unknown) => (isObj(set)
          ? { reps: set.reps, weight: set.weight, unit: set.unit ?? defaultUnit, durationSec: set.seconds }
          : set))
        : item.sets;
      return { wanted: { given: exercise, custom: custom === true, ...(exerciseId != null && { exerciseId }) }, exerciseId: exercise, note: item.note, sets };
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

type Plan = { assignments: [day: string, name: string][] | null; replace: boolean; goal: string | null };
function parsePlan(raw: unknown): Plan {
  if (raw == null) return { assignments: null, replace: false, goal: null };
  if (!isObj(raw)) throw new RequestError("plan must be an object");
  const goal = parseGoal(raw.goal);
  if (raw.replace != null && typeof raw.replace !== "boolean") throw new RequestError("plan.replace must be true or false");
  const replace = raw.replace === true;
  if (raw.assignments == null) {
    if (replace) throw new RequestError("plan.replace needs plan.assignments");
    return { assignments: null, replace, goal };
  }
  const entries = isObj(raw.assignments) ? Object.entries(raw.assignments) : [];
  if (!entries.length) throw new RequestError("plan.assignments must name at least one weekday");
  return { goal, replace, assignments: entries.map(([day, name]) => {
    if (!/^[0-6]$/.test(day)) throw new RequestError("plan.assignments: weekdays go from 0 (Sunday) to 6 (Saturday)");
    if (typeof name !== "string") throw new RequestError("plan.assignments: use the workout's name");
    return [day, name];
  }) };
}

const parseFlag = (v: unknown): boolean => {
  if (v === true || v === "1" || v === "true") return true;
  if (v === false || v === "0" || v === "false") return false;
  throw new RequestError("dryRun must be 1, true, 0 or false");
};

/** Whether only to report. `?dryRun=` and a `dryRun` in the body mean the same; anything unclear is refused, never written. */
export function parseDryRun(query: URLSearchParams, body: unknown): boolean {
  const flags = query.getAll("dryRun").map(parseFlag);
  if (isObj(body) && "dryRun" in body) flags.push(parseFlag(body.dryRun));
  if (new Set(flags).size > 1) throw new RequestError("dryRun is given twice with different values");
  return flags[0] ?? false;
}

/** One entry per distinct wanted exercise, looked up in the library. */
async function resolveExercises(db: Db, drafts: Draft[]): Promise<Map<string, ExerciseReport>> {
  const wanted = new Map<string, Wanted>();
  for (const item of drafts.flatMap((d) => d.sections.flatMap((s) => s.items))) {
    const key = wantedKey(item.wanted);
    if (!wanted.has(key)) wanted.set(key, item.wanted);
  }
  if (wanted.size > MAX_IMPORT_NAMES) throw new RequestError(`At most ${MAX_IMPORT_NAMES} different exercises at a time`);

  const bank = await db.select({ id: exerciseBank.id, name: exerciseBank.name, equipment: exerciseBank.equipment }).from(exerciseBank);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const customs = new Map(bank.filter((e) => e.id.startsWith(CUSTOM_PREFIX)).map((e) => [nameKey(e.name), e]));
  const match = createMatcher(bank);
  const resolve = ({ given, exerciseId, custom }: Wanted): ExerciseReport => {
    if (exerciseId) {
      const entry = byId.get(exerciseId);
      if (!entry) throw new RequestError(`${given}: there is no exercise with the id ${exerciseId.slice(0, 100)}`);
      return { given, matched: entry.name, exerciseId, score: 1, reason: "chosen-id", needsReview: false, createdCustom: false };
    }
    if (custom) {
      const own = customs.get(nameKey(given));
      return { given, matched: own?.name ?? given, exerciseId: own?.id ?? customExerciseId(given), score: 1, reason: "chosen-custom", needsReview: false, createdCustom: !own };
    }
    const found = match(given);
    return found
      ? { given, matched: found.entry.name, exerciseId: found.entry.id, score: found.score, reason: found.reason, needsReview: found.reason !== "same-name", createdCustom: false }
      : { given, matched: given, exerciseId: customExerciseId(given), score: 0, reason: "no-match", needsReview: true, createdCustom: true };
  };
  return new Map([...wanted].map(([key, w]) => [key, resolve(w)]));
}

type Workout = { id: string | null; name: string };
/** The week after the import. Days the import does not name stay as they are, unless `replace` is set. */
async function planWeek(db: Db, plan: Plan, saved: Map<string, Workout>, others: Workout[], ctx: OwnerContext) {
  if (!plan.assignments) return null;
  const named = new Map(plan.assignments.map(([day, name]) => {
    const workout = saved.get(nameKey(name));
    if (!workout) throw new RequestError(`plan.assignments: there is no workout called ${name.slice(0, 100)}`);
    return [day, workout];
  }));
  const current = await currentVersion(db, ctx);
  const byId = new Map([...saved.values(), ...others].map((w) => [w.id, w]));
  // An assignment whose workout was deleted counts as none.
  const before = new Map(Object.entries(current?.assignments ?? {}).flatMap(([day, id]) => (byId.has(id) ? [[day, byId.get(id)!] as const] : [])));
  const after = plan.replace ? named : new Map([...before, ...named]);
  const oldDays = current?.weekdays ?? [];
  const weekdays = [...new Set([...(plan.replace ? [] : oldDays), ...[...named.keys()].map(Number)])].sort((a, b) => a - b);
  const report: PlanReport = {
    replace: plan.replace,
    weekdays,
    assignments: Object.fromEntries([...after].map(([day, w]) => [day, w.name])),
    addedWeekdays: weekdays.filter((d) => !oldDays.includes(d)),
    removedWeekdays: oldDays.filter((d) => !weekdays.includes(d)).sort((a, b) => a - b),
    changed: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ weekday: d, was: before.get(String(d)), is: after.get(String(d)) }))
      .filter(({ was, is }) => was !== is).map(({ weekday, was, is }) => ({ weekday, from: was?.name ?? null, to: is?.name ?? null })),
  };
  return { report, after };
}

export async function importWorkouts(db: Db, body: unknown, ctx: OwnerContext, dryRun: boolean): Promise<ImportReport> {
  return withWriteLock(db, (tx) => runImport(tx, body, ctx, dryRun));
}

async function runImport(db: Db, body: unknown, ctx: OwnerContext, dryRun: boolean): Promise<ImportReport> {
  if (!isObj(body) || !Array.isArray(body.workouts) || !body.workouts.length) throw new RequestError("workouts must be a non-empty list");
  if (body.workouts.length > MAX_IMPORT_WORKOUTS) throw new RequestError(`At most ${MAX_IMPORT_WORKOUTS} workouts at a time`);
  const [prefs] = await db.select({ units: settings.units }).from(settings).limit(1);
  const drafts = body.workouts.map((w) => parseWorkout(w, prefs?.units ?? "lb"));
  const plan = parsePlan(body.plan);

  // One object per workout, shared with the plan: creating a workout fills in its id everywhere.
  const saved = new Map<string, Workout>();
  const others: Workout[] = [];
  for (const t of await listTemplates(db)) {
    // Oldest first, so the oldest is the one updated when two saved workouts share a name.
    const workout = { id: t.id, name: t.name };
    if (saved.has(nameKey(t.name))) others.push(workout);
    else saved.set(nameKey(t.name), workout);
  }
  const imported = new Set<string>();
  for (const d of drafts) {
    const key = nameKey(d.name);
    if (imported.has(key)) throw new RequestError(`${d.name}: the workout is in the list twice`);
    imported.add(key);
    const existing = saved.get(key);
    if (existing) existing.name = d.name;
    else saved.set(key, { id: null, name: d.name });
  }
  const week = await planWeek(db, plan, saved, others, ctx);
  const exercises = await resolveExercises(db, drafts);

  const report: ImportReport = {
    dryRun,
    workouts: drafts.map((d) => {
      const { id } = saved.get(nameKey(d.name))!;
      return { name: d.name, id, action: id ? "updated" : "created", sections: d.sections.length, exercises: d.sections.reduce((n, s) => n + s.items.length, 0) };
    }),
    exercises: [...exercises.values()],
    plan: week?.report ?? null,
    goal: plan.goal,
  };
  if (dryRun) return report;

  for (const e of exercises.values()) {
    if (e.createdCustom) e.exerciseId = (await createCustomExercise(db, { name: e.given })).id;
  }
  for (const [i, d] of drafts.entries()) {
    const input = { ...d, sections: d.sections.map((s) => ({
      ...s, items: s.items.map((item) => ({ ...item, exerciseId: exercises.get(wantedKey(item.wanted))!.exerciseId })),
    })) };
    const entry = report.workouts[i];
    const template = (entry.id && (await updateTemplate(db, entry.id, input))) || (await createTemplate(db, input));
    entry.id = template.id;
    saved.get(nameKey(d.name))!.id = template.id;
  }
  if (week) {
    const assignments: WeekdayAssignments = Object.fromEntries([...week.after].map(([day, w]) => [day, w.id!]));
    await setAssignments(db, { weekdays: week.report.weekdays, assignments }, ctx);
  }
  if (plan.goal) await updateSettings(db, { goal: plan.goal });
  return report;
}
