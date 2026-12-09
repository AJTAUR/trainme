import { ExerciseMedia } from "./ExerciseMedia";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

export function ExerciseCard({ exercise, onSelect }: { exercise: ExerciseSummary; onSelect?: (e: ExerciseSummary) => void }) {
  const muscles = exercise.primaryMuscles.join(", ");
  const body = (
    <>
      <ExerciseMedia exercise={exercise} className="h-16 w-16 shrink-0" />
      <div className="min-w-0">
        <p className="truncate font-medium">{exercise.name}</p>
        <p className="truncate text-sm text-neutral-500">
          {[muscles, exercise.equipment].filter(Boolean).join(" · ")}
        </p>
      </div>
    </>
  );
  const box = "flex min-h-[72px] items-center gap-3 rounded-lg border border-neutral-200 p-2 dark:border-neutral-800";
  if (onSelect) {
    return (
      <li>
        <button type="button" onClick={() => onSelect(exercise)} className={`${box} w-full text-left`}>{body}</button>
      </li>
    );
  }
  return <li className={box}>{body}</li>;
}
