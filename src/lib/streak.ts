import { addDays, daysBetween, isScheduled, localDate } from "./schedule";
import type { CompletedSession, Override, ScheduleVersion } from "./schedule";

export type { CompletedSession } from "./schedule";

export type StreakResult = {
  current: number;
  longest: number;
  total: number;
  daysSinceLastMiss: number | null;
  bonus: number;
};

export function computeStreak(i: {
  today: string;
  versions: ScheduleVersion[];
  overrides: Override[];
  sessions: CompletedSession[];
}): StreakResult {
  const { today, versions, overrides, sessions } = i;

  // Each session is credited to the local date it started, in its own timezone.
  // Sessions dated after today are ignored.
  const credited = new Set<string>();
  for (const s of sessions) {
    const d = localDate(s.startedAt, s.timezone);
    if (d <= today) credited.add(d);
  }

  let current = 0;
  let longest = 0;
  let total = 0;
  let lastMiss: string | null = null;

  if (versions.length > 0) {
    const start = versions.reduce((min, v) => (v.effectiveFrom < min ? v.effectiveFrom : min), versions[0].effectiveFrom);
    for (let d = start; d <= today; d = addDays(d, 1)) {
      if (!isScheduled(d, versions, overrides)) continue;
      if (credited.has(d)) {
        current += 1;
        total += 1;
        if (current > longest) longest = current;
      } else if (d < today) {
        current = 0;
        lastMiss = d;
      }
      // scheduled today, not yet done: neither a miss nor counted
    }
  }

  let bonus = 0;
  for (const d of credited) {
    if (!isScheduled(d, versions, overrides)) bonus += 1;
  }

  return {
    current,
    longest,
    total,
    daysSinceLastMiss: lastMiss === null ? null : daysBetween(lastMiss, today),
    bonus,
  };
}
