import type { SourceExercise } from "../scripts/import-exercises";

export const E2E_EMAIL = "test@example.com";
export const E2E_PASSWORD = "e2e-test-password-123";

/** Tiny offline exercise set (no network, no images) for the smoke test. */
export const FIXTURE_EXERCISES: SourceExercise[] = [
  { id: "Fixture_Bench_Press", name: "Fixture Bench Press", category: "strength", equipment: "barbell", primaryMuscles: ["chest"], instructions: ["Press the bar."], images: [] },
  { id: "Fixture_Plank", name: "Fixture Plank", category: "strength", equipment: "body only", primaryMuscles: ["abdominals"], instructions: ["Hold still."], images: [] },
  { id: "Fixture_Squat", name: "Fixture Squat", category: "strength", equipment: "barbell", primaryMuscles: ["quadriceps"], instructions: ["Squat down."], images: [] },
  { id: "Fixture_Curl", name: "Fixture Curl", category: "strength", equipment: "dumbbell", primaryMuscles: ["biceps"], instructions: ["Curl up."], images: [] },
];
