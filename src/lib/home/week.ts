import { addDays, dayNumber, weekdayOf } from "@/lib/schedule";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];

/** Sunday of the week containing `date` (YYYY-MM-DD, pure calendar math, no timezone involved). */
export function weekStart(date: string): string {
  return addDays(date, -weekdayOf(date));
}

export function addWeeks(date: string, n: number): string {
  return addDays(date, n * 7);
}

/** The 7 dates Sun..Sat of the week starting at `start`. */
export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function weeksBetween(a: string, b: string): number {
  return Math.round((dayNumber(weekStart(b)) - dayNumber(weekStart(a))) / 7);
}

/** "Dec 20 – 26" within one month, "Dec 28 – Jan 3" across months or years. */
export function weekRangeLabel(start: string): string {
  const end = addDays(start, 6);
  const [, sm, sd] = parts(start);
  const [, em, ed] = parts(end);
  return sm === em ? `${MONTHS_SHORT[sm - 1]} ${sd} – ${ed}` : `${MONTHS_SHORT[sm - 1]} ${sd} – ${MONTHS_SHORT[em - 1]} ${ed}`;
}

/** "Friday, December 25". */
export function longDateLabel(date: string): string {
  const [, m, d] = parts(date);
  return `${WEEKDAYS_LONG[weekdayOf(date)]}, ${MONTHS_LONG[m - 1]} ${d}`;
}

/** Distinct YYYY-MM months touched by the dates [from, to]. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 7)) {
    const m = d.slice(0, 7);
    if (!out.includes(m)) out.push(m);
  }
  const last = to.slice(0, 7);
  if (!out.includes(last)) out.push(last);
  return out;
}
