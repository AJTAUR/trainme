import type { TemplateItem } from "./templates";
import type { Unit } from "./units";

export type UiTrackingType = "weighted_reps" | "bodyweight_reps" | "timed";

/** Builds an item with type-appropriate defaults, clearing fields that do not apply. */
export function itemWithType(exerciseId: string, trackingType: UiTrackingType, unit: Unit, sets = 3): TemplateItem {
  const base = { exerciseId, trackingType, sets, unit };
  if (trackingType === "timed") return { ...base, durationSec: 30 };
  if (trackingType === "bodyweight_reps") return { ...base, reps: 10 };
  return { ...base, reps: 10, weight: 0 };
}
