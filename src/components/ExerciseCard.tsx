import type { ExerciseSummary } from "@/lib/exerciseSearch";

/** Simple library card; the full crossfading ExerciseMedia arrives in Task 7. */
export function ExerciseCard({ exercise }: { exercise: ExerciseSummary }) {
  const thumb = exercise.imageUrls[0];
  const muscles = exercise.primaryMuscles.join(", ");
  return (
    <li className="flex min-h-[72px] items-center gap-3 rounded-lg border border-neutral-200 p-2 dark:border-neutral-800">
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb} alt="" width={64} height={64} loading="lazy" className="h-16 w-16 shrink-0 rounded-md bg-neutral-100 object-cover" />
      ) : (
        <div aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-neutral-100 text-lg font-semibold text-neutral-500 dark:bg-neutral-800">
          {exercise.name.charAt(0)}
        </div>
      )}
      <div className="min-w-0">
        <p className="truncate font-medium">{exercise.name}</p>
        <p className="truncate text-sm text-neutral-500">
          {[muscles, exercise.equipment].filter(Boolean).join(" · ")}
        </p>
      </div>
    </li>
  );
}
