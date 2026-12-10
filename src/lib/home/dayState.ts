import { isScheduled, localDate, type Override, type ScheduleVersion } from "@/lib/schedule";

export type DayState = "done" | "bonus" | "missed" | "scheduled" | "rest";
export type SessionLike = { status: string; startedAt: string; timezone: string };

/** Local dates credited by COMPLETED sessions (each in its own timezone). */
export function completedDates(sessions: SessionLike[]): Set<string> {
  return new Set(sessions.filter((s) => s.status === "completed").map((s) => localDate(s.startedAt, s.timezone)));
}

export function abandonedDates(sessions: SessionLike[]): Set<string> {
  return new Set(sessions.filter((s) => s.status === "abandoned").map((s) => localDate(s.startedAt, s.timezone)));
}

/**
 * done = scheduled and completed; bonus = completed on an unscheduled day;
 * missed = scheduled, in the past (on/after the first schedule) and not completed;
 * scheduled = scheduled today/future (or today not yet done); rest = otherwise.
 */
export function dayState(
  date: string, today: string, versions: ScheduleVersion[], overrides: Override[], credited: Set<string>,
): DayState {
  const sched = isScheduled(date, versions, overrides);
  const did = credited.has(date);
  if (did) return sched ? "done" : "bonus";
  if (!sched) return "rest";
  return date < today ? "missed" : "scheduled";
}
