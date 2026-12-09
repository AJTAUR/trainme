import { ExerciseMedia } from "./ExerciseMedia";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

export function ExerciseCard({ exercise }: { exercise: ExerciseSummary }) {
  const muscles = exercise.primaryMuscles.join(", ");
  return (
    <li className="flex min-h-[72px] items-center gap-3 rounded-lg border border-neutral-200 p-2 dark:border-neutral-800">
      <ExerciseMedia exercise={exercise} className="h-16 w-16 shrink-0" />
      <div className="min-w-0">
        <p className="truncate font-medium">{exercise.name}</p>
        <p className="truncate text-sm text-neutral-500">
          {[muscles, exercise.equipment].filter(Boolean).join(" · ")}
        </p>
      </div>
    </li>
  );
}
