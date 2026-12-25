import type { TrackingType } from "@/db/schema";
import { itemWithType, placementOf, type UiTrackingType } from "@/lib/templateItemDefaults";
import type { Template, TemplateItem } from "@/lib/templates";

/**
 * Items of a saved workout after swapping the exercise at `position` ("Also change this
 * exercise in my saved workout"). Every other item is kept as is. Same tracking type:
 * only the exercise id changes (sets, reps, weight, duration kept). New type: the item
 * gets that type's defaults with the same set count and unit. Its section and note stay.
 *
 * Returns null when the saved workout no longer has `expectedExerciseId` at `position`
 * (it was edited since the workout started), so a stale swap never overwrites the wrong item.
 */
export function swapTemplateItem(
  items: TemplateItem[], position: number, expectedExerciseId: string | undefined,
  newExerciseId: string, trackingType: TrackingType,
): TemplateItem[] | null {
  const old = items[position];
  if (!old || expectedExerciseId === undefined || old.exerciseId !== expectedExerciseId) return null;
  const next = trackingType === old.trackingType
    ? { ...old, exerciseId: newExerciseId }
    : { ...itemWithType(newExerciseId, trackingType as UiTrackingType, old.unit, old.sets), ...placementOf(old) };
  return items.map((it, i) => (i === position ? next : it));
}

/**
 * Loads the saved workout, swaps the item and PUTs it back through /api/templates/[id].
 * Throws an Error with a short user-facing message on any failure.
 */
export async function updateTemplateAfterSwap(
  templateId: string, position: number, expectedExerciseId: string | undefined,
  newExerciseId: string, trackingType: TrackingType,
): Promise<Template> {
  const list = await fetch("/api/templates");
  if (!list.ok) throw new Error("Could not load your saved workout.");
  const template = ((await list.json()) as Template[]).find((t) => t.id === templateId);
  if (!template) throw new Error("Your saved workout no longer exists.");
  const items = swapTemplateItem(template.items, position, expectedExerciseId, newExerciseId, trackingType);
  if (!items) throw new Error("Your saved workout was changed since you started, so it was left as is.");
  const res = await fetch(`/api/templates/${templateId}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: template.name, items }),
  });
  if (!res.ok) {
    const msg = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    throw new Error(msg ? `Saved workout not updated: ${msg}` : "Saved workout not updated.");
  }
  return (await res.json()) as Template;
}
