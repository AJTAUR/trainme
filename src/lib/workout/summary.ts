import type { ActiveWorkout, SessionSetRow } from "@/lib/sync/types";
import { exactWeight, type Unit } from "@/lib/units";
import { setStatusOf } from "./playSession";
import { bump } from "./session";

export type WorkoutSummary = { setsDone: number; setsSkipped: number; volume: number; unit: Unit; activeMs: number };

/** What the summary screen shows: sets, volume (reps x weight) in the user's unit, time with the pauses taken out. */
export function summarize(w: ActiveWorkout, unit: Unit, nowMs: number): WorkoutSummary {
  let setsDone = 0;
  let setsSkipped = 0;
  let volume = 0;
  for (const s of w.sets) {
    const status = setStatusOf(s);
    if (status === "skipped") setsSkipped++;
    if (status !== "done") continue;
    setsDone++;
    if (s.actualReps && s.actualWeight) volume += s.actualReps * exactWeight(s.actualWeight, s.unit, unit);
  }
  const endMs = w.session.status === "paused" && w.pausedAt ? Date.parse(w.pausedAt) : w.session.endedAt ? Date.parse(w.session.endedAt) : nowMs;
  const activeMs = Math.max(0, endMs - Date.parse(w.session.startedAt) - w.session.pausedMs);
  return { setsDone, setsSkipped, volume: Math.round(volume * 10) / 10, unit, activeMs };
}

/** The set that carries the workout's note: the last one logged. */
export function noteTarget(w: ActiveWorkout): SessionSetRow | undefined {
  let last: SessionSetRow | undefined;
  for (const s of w.sets) {
    if (s.completedAt === null) continue;
    if (!last || Date.parse(s.completedAt) >= Date.parse(last.completedAt!)) last = s;
  }
  return last;
}

/** Saves the owner's note about the workout (sessions have no note column: it rides on the last logged set). */
export function withWorkoutNote(w: ActiveWorkout, text: string, now: Date): ActiveWorkout {
  const note = text.trim().slice(0, 2000);
  const target = noteTarget(w);
  if (!note || !target || target.note === note) return w;
  return { ...w, sets: w.sets.map((s) => (s.id === target.id ? { ...s, note, updatedAt: bump(s.updatedAt, now) } : s)) };
}
