import type { SetTarget, WeightUnit } from "@/db/schema";
import type { ActiveWorkout, SessionExerciseRow, SessionSetRow } from "@/lib/sync/types";
import { buildPlayQueue, DEFAULT_SECTION, type PlayStep, type Section } from "./sections";
import { bump, currentExerciseAt, type IdOptions, type SetPatch } from "./session";

/**
 * Pure helpers that connect the play queue (sections.ts) to the rows of a running session:
 * the queue is read back from the snapshot the session holds, so edits and swaps made during the
 * workout are what is played. Nothing here mutates its input.
 */

/** A set the owner chose to skip is stored as an unfinished set with this note (no schema change). */
export const SKIPPED_NOTE = "skipped";
export type SetStatus = "done" | "skipped" | "pending";

export function setStatusOf(s: SessionSetRow): SetStatus {
  if (s.completedAt !== null) return "done";
  return s.note === SKIPPED_NOTE ? "skipped" : "pending";
}

const isOpen = (w: ActiveWorkout) => w.session.status === "active" || w.session.status === "paused";

/**
 * Every set of the exercise at `position`, in play order. A swap after some sets leaves those on
 * the old row and moves the rest to a new one: old rows first, so set N of the position is
 * always the N-th set played.
 */
export function setsAt(w: ActiveWorkout, position: number): SessionSetRow[] {
  const out: SessionSetRow[] = [];
  for (const e of w.exercises) {
    if (e.position !== position) continue;
    out.push(...w.sets.filter((s) => s.sessionExerciseId === e.id).sort((a, b) => a.setNumber - b.setNumber));
  }
  return out;
}

function targetOf(row: SessionExerciseRow, set: SessionSetRow, index: number): SetTarget {
  const t: SetTarget = {};
  if (row.trackingType === "timed") {
    const secs = row.snapshot.targetDurationsSec;
    const d = secs?.length ? secs[index % secs.length] : row.snapshot.targetDurationSec;
    if (d !== undefined) t.durationSec = d;
    return t;
  }
  if (set.targetReps !== null) t.reps = set.targetReps;
  if (set.targetWeight !== null) { t.weight = set.targetWeight; t.unit = set.unit; }
  return t;
}

/** The queue of a session: sections from the snapshot, per-set targets from the set rows. */
export function playQueueOf(w: ActiveWorkout): PlayStep[] {
  const positions = [...new Set(w.exercises.map((e) => e.position))].sort((a, b) => a - b);
  const groups = new Map<number, Section>();
  const rowOf = new Map<number, SessionExerciseRow>();
  for (const position of positions) {
    const row = currentExerciseAt(w, position)!;
    rowOf.set(position, row);
    const sets = setsAt(w, position);
    const snap = row.snapshot;
    const perRound = Math.max(1, Math.min(snap.setsPerRound ?? sets.length, sets.length || 1));
    const key = snap.sectionPosition ?? 0;
    let section = groups.get(key);
    if (!section) {
      section = { name: snap.section ?? DEFAULT_SECTION, repeats: snap.sectionRepeats ?? 1, items: [] };
      groups.set(key, section);
    }
    section.items.push({
      exerciseId: snap.exerciseId ?? snap.name,
      name: snap.name,
      trackingType: row.trackingType,
      sets: Array.from({ length: perRound }, (_, i) => (sets[i] ? targetOf(row, sets[i], i) : {})),
      ...(snap.note && { note: snap.note }),
    });
  }
  const sections = [...groups].sort(([a], [b]) => a - b).map(([, s]) => s);
  // buildPlayQueue repeats round 1's targets; the rows may differ per round (an old edit), so read each step's own row.
  return buildPlayQueue(sections).map((step) => {
    const set = setsAt(w, step.exerciseIndex)[step.setIndex];
    const row = rowOf.get(step.exerciseIndex);
    if (!set || !row) return step;
    // After a swap the done sets sit on the old row: report the exercise that really did the set.
    const owner = w.exercises.find((e) => e.id === set.sessionExerciseId) ?? row;
    return { ...step, exerciseId: owner.snapshot.exerciseId ?? owner.snapshot.name, targets: targetOf(row, set, step.setIndex) };
  });
}

/** The set row that records `step` (undefined only if the rows were lost). */
export function setForStep(w: ActiveWorkout, step: PlayStep): SessionSetRow | undefined {
  return setsAt(w, step.exerciseIndex)[step.setIndex];
}

export function stepStatus(w: ActiveWorkout, step: PlayStep): SetStatus {
  const s = setForStep(w, step);
  return s ? setStatusOf(s) : "pending";
}

const replaceSet = (w: ActiveWorkout, next: SessionSetRow): ActiveWorkout =>
  ({ ...w, sets: w.sets.map((s) => (s.id === next.id ? next : s)) });

/**
 * Logs one specific set (completedAt = now), replacing an earlier log or skip of it. Actuals come
 * from `patch`, else from the set's targets; the sets are never locked, so redoing is allowed.
 */
export function logSetById(w: ActiveWorkout, setId: string, patch: SetPatch, now: Date): ActiveWorkout {
  if (!isOpen(w)) return w;
  const s = w.sets.find((x) => x.id === setId);
  if (!s) return w;
  const completedAt = now.toISOString();
  const next: SessionSetRow = {
    ...s,
    actualReps: patch.actualReps !== undefined ? patch.actualReps : s.targetReps,
    actualWeight: patch.actualWeight !== undefined ? patch.actualWeight : s.targetWeight,
    durationSec: patch.durationSec !== undefined ? patch.durationSec : null,
    completedAt,
    note: s.note === SKIPPED_NOTE ? null : s.note,
    updatedAt: bump(s.updatedAt, now),
  };
  if (Date.parse(completedAt) > Date.parse(next.updatedAt)) next.updatedAt = completedAt;
  return replaceSet(w, next);
}

/** Records a set as skipped: not completed, actuals cleared, noted. */
export function skipSetById(w: ActiveWorkout, setId: string, now: Date): ActiveWorkout {
  if (!isOpen(w)) return w;
  const s = w.sets.find((x) => x.id === setId);
  if (!s) return w;
  if (setStatusOf(s) === "skipped") return w;
  return replaceSet(w, {
    ...s, completedAt: null, actualReps: null, actualWeight: null, durationSec: null, note: SKIPPED_NOTE, updatedAt: bump(s.updatedAt, now),
  });
}

/**
 * Edits the targets of ONE exercise for this workout only (the saved workout is untouched).
 * `perRound` are the targets of one round's sets; every pending set takes the one at its place in
 * the round. Done or skipped sets keep what they have. The NUMBER of sets may change only while the
 * section does not repeat and nothing of the exercise has been done; otherwise a different length
 * is refused (the workout comes back unchanged).
 */
export function editExerciseTargets(
  w: ActiveWorkout, position: number, perRound: SetTarget[], now: Date, opts: IdOptions = {},
): ActiveWorkout {
  if (!isOpen(w) || !perRound.length) return w;
  const row = currentExerciseAt(w, position);
  if (!row) return w;
  let cur = w;
  let sets = setsAt(cur, position);
  const repeats = row.snapshot.sectionRepeats ?? 1;
  const before = Math.min(row.snapshot.setsPerRound ?? sets.length, sets.length);
  const started = sets.some((s) => setStatusOf(s) !== "pending");
  const countChanges = perRound.length !== before;
  if (countChanges && (repeats !== 1 || started)) return w;

  let snapshot = row.snapshot;
  if (countChanges) {
    const mine = cur.sets.filter((s) => s.sessionExerciseId === row.id).sort((a, b) => a.setNumber - b.setNumber);
    if (perRound.length < mine.length) {
      const drop = new Set(mine.slice(perRound.length).map((s) => s.id));
      cur = { ...cur, sets: cur.sets.filter((s) => !drop.has(s.id)) };
    } else {
      const newId = opts.newId ?? (() => crypto.randomUUID());
      const last = mine[mine.length - 1];
      const added: SessionSetRow[] = [];
      for (let n = mine.length + 1; n <= perRound.length; n++) {
        added.push({
          ...last, id: newId(), setNumber: n, actualReps: null, actualWeight: null, durationSec: null, completedAt: null,
          note: null, updatedAt: bump(row.updatedAt, now),
        });
      }
      cur = { ...cur, sets: [...cur.sets, ...added] };
    }
    snapshot = { ...snapshot, setsPerRound: perRound.length };
    sets = setsAt(cur, position);
  }

  if (row.trackingType === "timed") {
    const secs = perRound.map((t) => t.durationSec ?? snapshot.targetDurationSec ?? 30);
    const same = secs.every((x) => x === secs[0]);
    snapshot = { ...snapshot, targetDurationSec: secs[0] };
    if (same) delete snapshot.targetDurationsSec;
    else snapshot = { ...snapshot, targetDurationsSec: secs };
  }
  const snapChanged = JSON.stringify(snapshot) !== JSON.stringify(row.snapshot);

  const updates = new Map<string, SessionSetRow>();
  sets.forEach((s, i) => {
    if (setStatusOf(s) !== "pending" || row.trackingType === "timed") return;
    const t = perRound[i % perRound.length];
    const unit: WeightUnit = t.unit ?? s.unit;
    const next = { ...s, targetReps: t.reps ?? null, targetWeight: t.weight ?? null, unit };
    if (next.targetReps !== s.targetReps || next.targetWeight !== s.targetWeight || next.unit !== s.unit) {
      updates.set(s.id, { ...next, updatedAt: bump(s.updatedAt, now) });
    }
  });
  const changedCount = countChanges;
  if (!updates.size && !snapChanged && !changedCount) return w;
  return {
    ...cur,
    exercises: snapChanged || changedCount ? cur.exercises.map((e) => (e.id === row.id ? { ...e, snapshot, updatedAt: bump(e.updatedAt, now) } : e)) : cur.exercises,
    sets: cur.sets.map((s) => updates.get(s.id) ?? s),
  };
}

/** What `editExerciseTargets` starts from: the targets of one round as the sheet shows them. */
export function roundTargetsOf(queue: PlayStep[], position: number): SetTarget[] {
  return queue.filter((s) => s.exerciseIndex === position && s.round === 1).map((s) => ({ ...s.targets }));
}

/** The exercise row that records `step` (after a swap, done sets belong to the old exercise). */
export function rowForStep(w: ActiveWorkout, step: PlayStep): SessionExerciseRow | undefined {
  const set = setForStep(w, step);
  return (set && w.exercises.find((e) => e.id === set.sessionExerciseId)) ?? currentExerciseAt(w, step.exerciseIndex);
}

/** What ExerciseMedia needs to draw an exercise of the session. */
export function mediaOf(row: SessionExerciseRow) {
  return { name: row.snapshot.name, primaryMuscles: row.snapshot.muscles, imageUrls: row.snapshot.media, mediaUrl: row.snapshot.mediaUrl ?? null };
}

/** A note on one set ("felt heavy"). Empty clears it; a skipped set keeps its marker. */
export function noteSetById(w: ActiveWorkout, setId: string, text: string, now: Date): ActiveWorkout {
  if (!isOpen(w)) return w;
  const s = w.sets.find((x) => x.id === setId);
  if (!s || setStatusOf(s) === "skipped") return w;
  const note = text.trim().slice(0, 2000) || null;
  const next = note === SKIPPED_NOTE ? `${note}.` : note;
  if (next === s.note) return w;
  return replaceSet(w, { ...s, note: next, updatedAt: bump(s.updatedAt, now) });
}
