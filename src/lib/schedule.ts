/** `assignments`: weekday ("0" = Sunday) -> template id; days without one are "any workout". */
export type ScheduleVersion = { effectiveFrom: string; weekdays: number[]; assignments?: Record<string, string> };
export type Override = { date: string; scheduled: boolean; templateId?: string };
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

/** The version in force on a date: the latest one that started on or before it. */
export function versionOn<V extends ScheduleVersion>(date: string, versions: V[]): V | undefined {
  let active: V | undefined;
  for (const v of versions) {
    if (v.effectiveFrom <= date && (!active || v.effectiveFrom > active.effectiveFrom)) active = v;
  }
  return active;
}

export function isScheduled(date: string, versions: ScheduleVersion[], overrides: Override[]): boolean {
  const override = overrides.find((o) => o.date === date);
  if (override) return override.scheduled;
  return versionOn(date, versions)?.weekdays.includes(weekdayOf(date)) ?? false;
}

/** Whether a date is a workout day and which template it has (null: none in particular). */
export function plannedOn(
  date: string, versions: ScheduleVersion[], overrides: Override[],
): { scheduled: boolean; templateId: string | null } {
  if (!isScheduled(date, versions, overrides)) return { scheduled: false, templateId: null };
  const own = overrides.find((o) => o.date === date)?.templateId;
  return { scheduled: true, templateId: own ?? versionOn(date, versions)?.assignments?.[weekdayOf(date)] ?? null };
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
