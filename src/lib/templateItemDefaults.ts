import type { TemplateItem } from "./templates";
import type { Unit } from "./units";

export type UiTrackingType = "weighted_reps" | "bodyweight_reps" | "timed";

/** The three tracking types offered in the UI (template builder, swap sheet). */
export const TRACKING_OPTIONS: { value: UiTrackingType; label: string }[] = [
  { value: "weighted_reps", label: "Weighted" },
  { value: "bodyweight_reps", label: "Bodyweight" },
  { value: "timed", label: "Timed" },
];

/** Builds an item with type-appropriate defaults, clearing fields that do not apply. */
export function itemWithType(exerciseId: string, trackingType: UiTrackingType, unit: Unit, sets = 3): TemplateItem {
  const base = { exerciseId, trackingType, sets, unit };
  if (trackingType === "timed") return { ...base, durationSec: 30 };
  if (trackingType === "bodyweight_reps") return { ...base, reps: 10 };
  return { ...base, reps: 10, weight: 0 };
}

/** The fields that say where an item sits in its workout; they stay when the exercise or its type changes. */
export function placementOf(item: TemplateItem): Pick<TemplateItem, "section" | "sectionPosition" | "sectionRepeats" | "note"> {
  const { section, sectionPosition, sectionRepeats, note } = item;
  return { ...(sectionPosition !== undefined && { section, sectionPosition, sectionRepeats }), ...(note !== undefined && { note }) };
}
