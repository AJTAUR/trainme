import type { ExerciseSnapshot, WeightUnit } from "@/db/schema";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { ActiveWorkout, SessionExerciseRow, SessionSetRow, SyncBatch } from "@/lib/sync/types";
import type { TemplateItem } from "@/lib/templates";

/**
 * Pure workout-session logic. Every function returns a NEW ActiveWorkout and
 * never mutates its inputs. Each row a function changes gets `updatedAt`
 * bumped to `now`, strictly later than its previous value (so last-write-wins
 * sync never drops an edit made in the same millisecond or after a clock step back).
 *
 * Set semantics: targets (`targetReps`, `targetWeight`) come from the template;
 * actuals stay null until the owner edits or completes the set. A set is
 * "logged" once it has `completedAt`. For timed exercises the target seconds
 * live in the exercise snapshot (`targetDurationSec`) and `durationSec` on a
 * set is the actual time, filled when it is completed.
 */

export type { ActiveWorkout } from "@/lib/sync/types";
export type ExerciseInfo = Pick<ExerciseSummary, "id" | "name" | "primaryMuscles" | "imageUrls" | "mediaUrl">;
export type ExerciseLookup = Record<string, ExerciseInfo | undefined>;
export type TemplateLike = { id: string; name: string; items: TemplateItem[] };
export type IdOptions = { newId?: () => string };
export type SetPatch = { actualReps?: number | null; actualWeight?: number | null; durationSec?: number | null };

/** One logged set of a past session (input/output of previousPerformance and the last-sets API). */
export type SetSummary = {
  sessionId: string;
  startedAt: string;
  exerciseId: string;
  setNumber: number;
  actualReps: number | null;
  actualWeight: number | null;
  unit: WeightUnit;
  durationSec: number | null;
};

export const STALE_MS = 12 * 60 * 60 * 1000;

const defaultId = () => crypto.randomUUID();

/** ISO time for a row update: `now`, but always strictly after `prev`. */
function bump(prev: string, now: Date): string {
  const p = Date.parse(prev);
  const n = now.getTime();
  return new Date(Number.isFinite(p) && n <= p ? p + 1 : n).toISOString();
}

export function snapshotOf(e: ExerciseInfo, targetDurationSec?: number): ExerciseSnapshot {
  const s: ExerciseSnapshot = {
    exerciseId: e.id, name: e.name, muscles: [...e.primaryMuscles], media: [...e.imageUrls], mediaUrl: e.mediaUrl,
  };
  if (targetDurationSec !== undefined) s.targetDurationSec = targetDurationSec;
  return s;
}

/** Exercise id of a session exercise (snapshot id, if recorded). */
export const exerciseIdOf = (e: SessionExerciseRow): string | undefined => e.snapshot.exerciseId;

export const setsFor = (w: ActiveWorkout, sessionExerciseId: string): SessionSetRow[] =>
  w.sets.filter((s) => s.sessionExerciseId === sessionExerciseId).sort((a, b) => a.setNumber - b.setNumber);

export const loggedSetCount = (w: ActiveWorkout): number => w.sets.filter((s) => s.completedAt !== null).length;

function plannedSet(id: string, sessionExerciseId: string, setNumber: number, from: {
  targetReps: number | null; targetWeight: number | null; unit: WeightUnit;
}, nowIso: string): SessionSetRow {
  return {
    id, sessionExerciseId, setNumber,
    targetReps: from.targetReps, targetWeight: from.targetWeight,
    actualReps: null, actualWeight: null, unit: from.unit,
    durationSec: null, distance: null, completedAt: null, note: null, updatedAt: nowIso,
  };
}

export function startSession(
  template: TemplateLike,
  exercises: ExerciseLookup,
  now: Date,
  tz: string,
  opts: IdOptions = {},
): ActiveWorkout {
  const newId = opts.newId ?? defaultId;
  const nowIso = now.toISOString();
  const sessionId = newId();
  const rows: SessionExerciseRow[] = [];
  const sets: SessionSetRow[] = [];
  template.items.forEach((item, position) => {
    const info = exercises[item.exerciseId] ?? {
      id: item.exerciseId, name: item.exerciseId, primaryMuscles: [], imageUrls: [], mediaUrl: null,
    };
    const id = newId();
    rows.push({
      id, sessionId, position,
      snapshot: snapshotOf(info, item.trackingType === "timed" ? item.durationSec : undefined),
      trackingType: item.trackingType, replacedFrom: null, updatedAt: nowIso,
    });
    for (let n = 1; n <= item.sets; n++) {
      sets.push(plannedSet(newId(), id, n, {
        targetReps: item.reps ?? null, targetWeight: item.weight ?? null, unit: item.unit,
      }, nowIso));
    }
  });
  return {
    session: {
      id: sessionId, status: "active", startedAt: nowIso, endedAt: null, pausedMs: 0, timezone: tz, updatedAt: nowIso,
    },
    exercises: rows,
    sets,
    templateName: template.name,
    pausedAt: null,
  };
}

const replaceSet = (w: ActiveWorkout, next: SessionSetRow): ActiveWorkout =>
  ({ ...w, sets: w.sets.map((s) => (s.id === next.id ? next : s)) });

function applyPatch(s: SessionSetRow, patch: SetPatch): SessionSetRow {
  const out = { ...s };
  if (patch.actualReps !== undefined) out.actualReps = patch.actualReps;
  if (patch.actualWeight !== undefined) out.actualWeight = patch.actualWeight;
  if (patch.durationSec !== undefined) out.durationSec = patch.durationSec;
  return out;
}

/** Edits a set's actuals (planned or completed). Targets are never touched. */
export function editSet(w: ActiveWorkout, setId: string, patch: SetPatch, now: Date): ActiveWorkout {
  const s = w.sets.find((x) => x.id === setId);
  if (!s) return w;
  const next = applyPatch(s, patch);
  if (next.actualReps === s.actualReps && next.actualWeight === s.actualWeight && next.durationSec === s.durationSec) return w;
  return replaceSet(w, { ...next, updatedAt: bump(s.updatedAt, now) });
}

/** Appends a planned set copying the last set's targets and unit. */
export function addSet(w: ActiveWorkout, sessionExerciseId: string, now: Date, opts: IdOptions = {}): ActiveWorkout {
  const e = w.exercises.find((x) => x.id === sessionExerciseId);
  if (!e) return w;
  const existing = setsFor(w, sessionExerciseId);
  const last = existing[existing.length - 1];
  const from = last ?? { targetReps: null, targetWeight: null, unit: "lb" as WeightUnit };
  const setNumber = (last?.setNumber ?? 0) + 1;
  // A new row has no previous updatedAt of its own; keep it after the exercise's.
  const set = plannedSet((opts.newId ?? defaultId)(), sessionExerciseId, setNumber, from, bump(e.updatedAt, now));
  return { ...w, sets: [...w.sets, set] };
}

/**
 * Completes the next planned set of an exercise with `completedAt = now`.
 * Actuals default to what the owner already typed, else to the targets.
 * If every set is done, a new set is appended and completed.
 */
export function logSet(w: ActiveWorkout, sessionExerciseId: string, patch: SetPatch, now: Date, opts: IdOptions = {}): ActiveWorkout {
  if (!w.exercises.some((e) => e.id === sessionExerciseId)) return w;
  let cur = w;
  let target = setsFor(cur, sessionExerciseId).find((s) => s.completedAt === null);
  if (!target) {
    cur = addSet(cur, sessionExerciseId, now, opts);
    const all = setsFor(cur, sessionExerciseId);
    target = all[all.length - 1];
  }
  const done = applyPatch(target, patch);
  done.actualReps = done.actualReps ?? target.targetReps;
  done.actualWeight = done.actualWeight ?? target.targetWeight;
  done.completedAt = now.toISOString();
  done.updatedAt = bump(target.updatedAt, now);
  if (Date.parse(done.completedAt) > Date.parse(done.updatedAt)) done.updatedAt = done.completedAt;
  return replaceSet(cur, done);
}

/**
 * Swaps the exercise at `position` for this session only. The row keeps its id,
 * position and completed sets; its snapshot becomes the new exercise and
 * `replacedFrom` records the old exercise id. Planned sets keep their targets
 * as editable defaults and lose any half-typed actuals. The template is untouched.
 */
export function swapExercise(w: ActiveWorkout, position: number, newExercise: ExerciseInfo, now: Date): ActiveWorkout {
  const e = w.exercises.find((x) => x.position === position);
  if (!e) return w;
  const swapped: SessionExerciseRow = {
    ...e,
    snapshot: snapshotOf(newExercise, e.snapshot.targetDurationSec),
    replacedFrom: e.snapshot.exerciseId ?? e.snapshot.name,
    updatedAt: bump(e.updatedAt, now),
  };
  return {
    ...w,
    exercises: w.exercises.map((x) => (x.id === e.id ? swapped : x)),
    sets: w.sets.map((s) => {
      if (s.sessionExerciseId !== e.id || s.completedAt !== null) return s;
      if (s.actualReps === null && s.actualWeight === null && s.durationSec === null) return s;
      return { ...s, actualReps: null, actualWeight: null, durationSec: null, updatedAt: bump(s.updatedAt, now) };
    }),
  };
}

/** Milliseconds of the pause in progress (0 if running). Never negative. */
function openPauseMs(w: ActiveWorkout, now: Date): number {
  if (w.session.status !== "paused" || !w.pausedAt) return 0;
  return Math.max(0, now.getTime() - Date.parse(w.pausedAt));
}

export function pauseSession(w: ActiveWorkout, now: Date): ActiveWorkout {
  if (w.session.status !== "active") return w;
  return {
    ...w,
    session: { ...w.session, status: "paused", updatedAt: bump(w.session.updatedAt, now) },
    pausedAt: now.toISOString(),
  };
}

export function resumeSession(w: ActiveWorkout, now: Date): ActiveWorkout {
  if (w.session.status !== "paused") return w;
  return {
    ...w,
    session: {
      ...w.session, status: "active", pausedMs: w.session.pausedMs + openPauseMs(w, now),
      updatedAt: bump(w.session.updatedAt, now),
    },
    pausedAt: null,
  };
}

const isOpen = (w: ActiveWorkout) => w.session.status === "active" || w.session.status === "paused";

function end(w: ActiveWorkout, status: "completed" | "abandoned", now: Date): ActiveWorkout {
  return {
    ...w,
    session: {
      ...w.session, status, endedAt: now.toISOString(), pausedMs: w.session.pausedMs + openPauseMs(w, now),
      updatedAt: bump(w.session.updatedAt, now),
    },
    pausedAt: null,
  };
}

/** Ends the workout: `completed` with at least one logged set, otherwise `abandoned`. */
export function finish(w: ActiveWorkout, now: Date): ActiveWorkout {
  if (!isOpen(w)) return w;
  return end(w, loggedSetCount(w) > 0 ? "completed" : "abandoned", now);
}

export function abandon(w: ActiveWorkout, now: Date): ActiveWorkout {
  if (!isOpen(w)) return w;
  return end(w, "abandoned", now);
}

/** Latest updatedAt across every row of the workout (epoch ms). */
export function lastActivityMs(w: ActiveWorkout): number {
  let max = -Infinity;
  for (const r of [w.session, ...w.exercises, ...w.sets]) {
    const t = Date.parse(r.updatedAt);
    if (t > max) max = t;
  }
  return max;
}

/** An open (active/paused) workout untouched for more than 12 h is treated as abandoned. */
export function isStale(w: ActiveWorkout, now: Date): boolean {
  return isOpen(w) && now.getTime() - lastActivityMs(w) > STALE_MS;
}

/** Rows of `next` that are new or whose updatedAt differs from `prev` (what must be synced). */
export function diffWorkout(prev: ActiveWorkout | null, next: ActiveWorkout): SyncBatch {
  const seen = new Map<string, string>();
  if (prev) for (const r of [prev.session, ...prev.exercises, ...prev.sets]) seen.set(r.id, r.updatedAt);
  const changed = <T extends { id: string; updatedAt: string }>(r: T) => seen.get(r.id) !== r.updatedAt;
  return {
    sessions: [next.session].filter(changed),
    sessionExercises: next.exercises.filter(changed),
    sets: next.sets.filter(changed),
  };
}

/** Sets of the most recent session (by startedAt) that included `exerciseId`, by set number. */
export function previousPerformance(history: SetSummary[], exerciseId: string): SetSummary[] {
  const mine = history.filter((s) => s.exerciseId === exerciseId);
  if (!mine.length) return [];
  let latest = mine[0];
  for (const s of mine) {
    if (Date.parse(s.startedAt) > Date.parse(latest.startedAt)) latest = s;
  }
  return mine.filter((s) => s.sessionId === latest.sessionId).sort((a, b) => a.setNumber - b.setNumber);
}
