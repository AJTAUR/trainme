"use client";

import { ExerciseMedia } from "@/components/ExerciseMedia";
import type { SessionExerciseRow, SessionSetRow } from "@/lib/sync/types";
import { formatDuration } from "@/lib/timer";
import type { LastSet } from "@/lib/workout/lastSets";
import type { SetPatch } from "@/lib/workout/session";
import { SetRow } from "./SetRow";
import { TimedSetTimer } from "./TimedSetTimer";

const fmtWeight = (w: number | null, unit: string) => (w === null ? "" : `${w} ${unit}`);

/** "25 lb × 12", "× 12" (bodyweight) or "0:45" (timed). */
export function describeSet(s: Pick<LastSet, "actualReps" | "actualWeight" | "unit" | "durationSec">): string {
  if (s.durationSec !== null && s.actualReps === null) return formatDuration(s.durationSec * 1000);
  const w = fmtWeight(s.actualWeight, s.unit);
  const r = s.actualReps === null ? "" : `× ${s.actualReps}`;
  return [w, r].filter(Boolean).join(" ") || "done";
}

function targetText(e: SessionExerciseRow, sets: SessionSetRow[]): string {
  const n = sets.length;
  if (e.trackingType === "timed") return `${n} × ${formatDuration((e.snapshot.targetDurationSec ?? 0) * 1000)}`;
  const first = sets[0];
  if (!first) return "";
  const reps = first.targetReps === null ? "" : ` × ${first.targetReps}`;
  const weight = first.targetWeight ? ` @ ${first.targetWeight} ${first.unit}` : "";
  return `${n}${reps}${weight}`;
}

type Props = {
  exercise: SessionExerciseRow;
  sets: SessionSetRow[];
  lastTime: LastSet[] | undefined;
  onLog: (patch: SetPatch) => void;
  onEdit: (setId: string, patch: SetPatch) => void;
  onUndo: (setId: string) => void;
  onAddSet: () => void;
  onSwap: () => void;
};

/** One exercise card: form visual, target vs last time, set rows, complete/timer, add set, swap. */
export function ExercisePanel({ exercise, sets, lastTime, onLog, onEdit, onUndo, onAddSet, onSwap }: Props) {
  const { snapshot, trackingType } = exercise;
  const next = sets.find((s) => s.completedAt === null);
  const doneCount = sets.filter((s) => s.completedAt !== null).length;
  const allDone = sets.length > 0 && !next;
  const media = { name: snapshot.name, primaryMuscles: snapshot.muscles, imageUrls: snapshot.media, mediaUrl: snapshot.mediaUrl ?? null };

  return (
    <section aria-label={snapshot.name} className={`space-y-3 rounded-card bg-surface p-3 shadow-soft ${allDone ? "ring-2 ring-success" : ""}`}>
      <ExerciseMedia key={snapshot.exerciseId ?? snapshot.name} exercise={media} className="aspect-[16/10] w-full" />
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-tight">{snapshot.name}</h2>
          {exercise.replacedFrom && <p className="text-xs text-muted">Swapped in for this workout</p>}
          <p className="text-sm text-muted">Target: {targetText(exercise, sets)}</p>
          <p className="text-sm text-muted">
            {lastTime === undefined ? " " : lastTime.length ? `Last time: ${lastTime.map(describeSet).join(", ")}` : "Last time: first time"}
          </p>
        </div>
        <button type="button" onClick={onSwap} className="min-h-11 min-w-11 shrink-0 rounded-field border border-line px-3 text-sm font-semibold">
          Swap
        </button>
      </div>

      <ol className="space-y-1">
        {sets.map((s) => (
          <SetRow
            key={s.id}
            set={s}
            trackingType={trackingType}
            targetDurationSec={snapshot.targetDurationSec}
            onEdit={(patch) => onEdit(s.id, patch)}
            onUndo={() => onUndo(s.id)}
          />
        ))}
      </ol>

      {next && trackingType === "timed" && (
        <TimedSetTimer
          key={next.id}
          setId={next.id}
          setNumber={next.setNumber}
          targetSec={snapshot.targetDurationSec ?? 30}
          label={snapshot.name}
          onComplete={(durationSec) => onLog({ durationSec })}
        />
      )}
      {next && trackingType !== "timed" && (
        <button type="button" onClick={() => onLog({})} className="flex min-h-14 w-full items-center justify-center rounded-card bg-primary text-lg font-bold text-primary-ink active:opacity-90">
          Complete set {next.setNumber}
        </button>
      )}
      {allDone && <p className="text-center text-sm font-semibold text-success">All {doneCount} sets done</p>}
      <button type="button" onClick={onAddSet} className="flex min-h-11 w-full items-center justify-center rounded-field border border-dashed border-line text-sm">
        Add set
      </button>
    </section>
  );
}
