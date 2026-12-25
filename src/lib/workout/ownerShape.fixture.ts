import type { TemplateItem } from "@/lib/templates";
import { startSession, type ExerciseInfo, type ExerciseLookup, type TemplateLike } from "./session";
import type { ActiveWorkout } from "@/lib/sync/types";

/** Invented exercises shaped like the owner's real workouts: no real data. */
const names = ["Slow March", "Arm Circles", "Hip Hinge Drill", "Chest Press Machine", "Seated Row Machine", "Cable Curl", "Pushdown", "Plank", "Crunch", "Leg Raise", "Bird Dog"];
export const FIXTURE_BANK: ExerciseLookup = Object.fromEntries(names.map((n, i): [string, ExerciseInfo] => [
  `ex${i}`, { id: `ex${i}`, name: n, primaryMuscles: i % 2 ? ["chest"] : ["abdominals"], imageUrls: [`https://img/ex${i}/0.jpg`, `https://img/ex${i}/1.jpg`], mediaUrl: null },
]));

const item = (n: number, section: string, pos: number, repeats: number, over: Partial<TemplateItem>): TemplateItem => ({
  exerciseId: `ex${n}`, trackingType: "weighted_reps", sets: 1, reps: 10, unit: "lb", section, sectionPosition: pos, sectionRepeats: repeats, ...over,
});

/**
 * Warm-up: 3 timed x 1 set. Machines A: 2 items x 3 sets. Superset: repeats 3, 2 items x 1 set.
 * Core: repeats 2, 4 items x 1 set. 3 + 6 + 6 + 8 = 23 steps, 11 exercises.
 */
export const OWNER_SHAPE: TemplateLike = {
  id: "tpl-1", name: "Test Upper",
  items: [
    item(0, "Warm-up", 0, 1, { trackingType: "timed", durationSec: 30, reps: undefined }),
    item(1, "Warm-up", 0, 1, { trackingType: "timed", durationSec: 30, reps: undefined }),
    item(2, "Warm-up", 0, 1, { trackingType: "timed", durationSec: 45, reps: undefined }),
    item(3, "Machines A", 1, 1, { sets: 3, reps: 10, weight: 30 }),
    item(4, "Machines A", 1, 1, { sets: 3, reps: 12, weight: 40 }),
    item(5, "Superset", 2, 3, { reps: 12, weight: 15 }),
    item(6, "Superset", 2, 3, { reps: 15, weight: 20 }),
    item(7, "Core", 3, 2, { trackingType: "timed", durationSec: 20, reps: undefined }),
    item(8, "Core", 3, 2, { trackingType: "bodyweight_reps", reps: 15 }),
    item(9, "Core", 3, 2, { trackingType: "bodyweight_reps", reps: 12 }),
    item(10, "Core", 3, 2, { trackingType: "timed", durationSec: 20, reps: undefined }),
  ],
};

export function ownerWorkout(now = new Date("2026-12-25T10:00:00.000Z")): ActiveWorkout {
  let n = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  return startSession(OWNER_SHAPE, FIXTURE_BANK, now, "America/New_York", { newId });
}
