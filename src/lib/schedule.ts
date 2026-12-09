export type ScheduleVersion = { effectiveFrom: string; weekdays: number[] };
export type Override = { date: string; scheduled: boolean };
export type CompletedSession = { id: string; startedAt: string; timezone: string };

/** Parse YYYY-MM-DD into a UTC day number (days since epoch). No local-time math. */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function fromDayNumber(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  return fromDayNumber(dayNumber(date) + n);
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

/** Weekday 0=Sun of a date-only string. */
export function weekdayOf(date: string): number {
  return new Date(dayNumber(date) * 86_400_000).getUTCDay();
}

export function isScheduled(date: string, versions: ScheduleVersion[], overrides: Override[]): boolean {
  const override = overrides.find((o) => o.date === date);
  if (override) return override.scheduled;
  let active: ScheduleVersion | undefined;
  for (const v of versions) {
    if (v.effectiveFrom <= date && (!active || v.effectiveFrom > active.effectiveFrom)) active = v;
  }
  return active ? active.weekdays.includes(weekdayOf(date)) : false;
}

/** Local calendar date (YYYY-MM-DD) of an instant in an IANA timezone. */
export function localDate(startedAt: string, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(startedAt));
}

export function validateScheduleChange(change: { date: string }, today: string): { ok: boolean; reason?: string } {
  if (change.date < today) return { ok: false, reason: "Past days cannot be changed" };
  return { ok: true };
}
