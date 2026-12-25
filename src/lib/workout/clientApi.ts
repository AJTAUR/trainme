import type { Template } from "@/lib/templates";

/** Browser-side calls for managing workouts, shared by the list, the preview and the builder. */

const readError = async (res: Response, fallback: string) =>
  ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? fallback;

/** Deletes a workout. `removedFromPlan` lists the weekdays that lost it (they become rest days). */
export async function deleteWorkout(id: string): Promise<{ removedFromPlan: string[] }> {
  const res = await fetch(`/api/templates/${id}`, { method: "DELETE" });
  // Already gone counts as deleted.
  if (res.status === 404) return { removedFromPlan: [] };
  if (!res.ok) throw new Error(await readError(res, "Could not delete this workout."));
  const body = (await res.json().catch(() => null)) as { removedFromPlan?: string[] } | null;
  return { removedFromPlan: body?.removedFromPlan ?? [] };
}

/** Copies a workout as "<name> copy". Returns the new workout. */
export async function duplicateWorkout(id: string): Promise<Template> {
  const get = await fetch(`/api/templates/${id}`);
  if (!get.ok) throw new Error(await readError(get, "Could not copy this workout."));
  const t = (await get.json()) as Template;
  const res = await fetch("/api/templates", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: `${t.name} copy`.slice(0, 100), kind: t.kind, durationMins: t.durationMins, notes: t.notes,
      sections: t.sections.map((s) => ({
        name: s.name, repeats: s.repeats,
        items: s.items.map((i) => ({ exerciseId: i.exerciseId, trackingType: i.trackingType, sets: i.sets, ...(i.note && { note: i.note }) })),
      })),
    }),
  });
  if (!res.ok) throw new Error(await readError(res, "Could not copy this workout."));
  return (await res.json()) as Template;
}

/** "Removed from Sun. That day is now a rest day." or null when it was not in the plan. */
export function planNotice(days: string[]): string | null {
  if (!days.length) return null;
  const list = days.length === 1 ? days[0] : `${days.slice(0, -1).join(", ")} and ${days.at(-1)}`;
  return `Removed from ${list}. ${days.length === 1 ? "That day is" : "Those days are"} now ${days.length === 1 ? "a rest day" : "rest days"}.`;
}
