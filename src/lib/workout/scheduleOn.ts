/** "Schedule on…": which weekdays a workout is assigned to, as the body of PUT /api/schedule. */
export type PlanNow = { weekdays: number[]; assignments: Record<string, string> };

export const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const daysOf = (plan: PlanNow, templateId: string): number[] =>
  Object.entries(plan.assignments).filter(([, id]) => id === templateId).map(([d]) => Number(d)).sort((a, b) => a - b);

/**
 * Makes `chosen` the days this workout is on. Other workouts keep their days; a day the workout
 * leaves stops being a workout day (rest day); a chosen day takes this workout, replacing another.
 */
export function scheduleBody(plan: PlanNow, templateId: string, chosen: number[]): PlanNow {
  const assignments: Record<string, string> = {};
  for (const [d, id] of Object.entries(plan.assignments)) if (id !== templateId && !chosen.includes(Number(d))) assignments[d] = id;
  for (const d of chosen) assignments[String(d)] = templateId;
  const left = daysOf(plan, templateId).filter((d) => !chosen.includes(d));
  const weekdays = [...new Set([...plan.weekdays.filter((d) => !left.includes(d)), ...chosen])].sort((a, b) => a - b);
  return { weekdays, assignments };
}

const KEY = "trainme.flash";
/** A one-line message for the next screen (e.g. after deleting from the preview). */
export function setFlash(text: string) {
  try { sessionStorage.setItem(KEY, text); } catch { /* private mode */ }
}
export function takeFlash(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v) sessionStorage.removeItem(KEY);
    return v;
  } catch { return null; }
}
