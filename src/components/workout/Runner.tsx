"use client";

import { useEffect, useState } from "react";
import type { ActiveWorkout } from "@/lib/sync/types";
import { adjust } from "@/lib/timer";
import { primeAudio } from "@/lib/workout/beep";
import type { LastSet } from "@/lib/workout/lastSets";
import { onTimedSetCancelled } from "@/lib/workout/timedSetHooks";
import { updateTemplateAfterSwap } from "@/lib/workout/templateSwap";
import {
  abandon, addSet, currentExerciseAt, editSet, finish, logSet, loggedSetCount, orderedExercises, pauseSession,
  resumeSession, setsFor, swapExercise, undoSet, type ExerciseInfo, type SetPatch,
} from "@/lib/workout/session";
import ScreenFrame from "@/components/shell/ScreenFrame";
import { ExercisePanel } from "./ExercisePanel";
import { FinishBar } from "./FinishBar";
import { RestTimer } from "./RestTimer";
import { SwapSheet, type SwapChoice } from "./SwapSheet";
import { clearStoredTimedSet } from "./TimedSetTimer";
import { SyncStatusChip } from "./SyncStatusChip";

const doneLabel = (n: number) => `${n} ${n === 1 ? "set" : "sets"} done`;
const restUntil = (sec: number) => ({ endsAt: Date.now() + sec * 1000 });

type Apply = (fn: (w: ActiveWorkout) => ActiveWorkout) => ActiveWorkout | null;

/** Fetches "last time" sets once per exercise id (refetches after a swap introduces a new id). */
function useLastSets(exerciseIds: string[]): Record<string, LastSet[]> {
  const [byId, setById] = useState<Record<string, LastSet[]>>({});
  const key = [...new Set(exerciseIds)].sort().join(",");
  useEffect(() => {
    let cancelled = false;
    for (const id of key ? key.split(",") : []) {
      if (byId[id]) continue;
      fetch(`/api/history/last-sets?exerciseId=${encodeURIComponent(id)}`)
        .then((r) => (r.ok ? (r.json() as Promise<LastSet[]>) : Promise.reject(new Error(String(r.status)))))
        .then((sets) => { if (!cancelled) setById((m) => ({ ...m, [id]: sets })); })
        .catch(() => { /* offline: simply no "last time" line */ });
    }
    return () => { cancelled = true; };
    // byId is read only to skip ids already fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return byId;
}

type Props = {
  workout: ActiveWorkout;
  apply: Apply;
  storageFailed: boolean;
  wake: { held: boolean; warning: string | null; retry: () => void };
  restDefaultSec: number;
  autoRest: boolean;
  onEnded: (w: ActiveWorkout) => void;
};

/** The whole workout on one scrolling screen with a fixed bottom bar. */
export function Runner({ workout, apply, storageFailed, wake, restDefaultSec, autoRest, onEnded }: Props) {
  const [swapping, setSwapping] = useState<number | null>(null);
  const [rest, setRest] = useState<{ endsAt: number } | null>(null);
  const [templateNote, setTemplateNote] = useState<{ ok: boolean; text: string } | null>(null);
  const exercises = orderedExercises(workout);
  const lastSets = useLastSets(exercises.map((e) => e.snapshot.exerciseId).filter((x): x is string => !!x));
  const paused = workout.session.status === "paused";
  const swapTarget = swapping === null ? undefined : currentExerciseAt(workout, swapping);

  const log = (seId: string, patch: SetPatch) => {
    primeAudio(); // inside the tap: iOS only lets the rest timer beep after a gesture
    apply((w) => logSet(w, seId, patch, new Date()));
    if (autoRest && restDefaultSec > 0) setRest(restUntil(restDefaultSec));
  };
  const end = (fn: (w: ActiveWorkout, now: Date) => ActiveWorkout) => {
    // A timed set may be counting down (its push is scheduled): cancel every open one.
    const open = new Set<string>();
    const stored = clearStoredTimedSet();
    if (stored) open.add(stored);
    for (const e of exercises) {
      if (e.trackingType !== "timed" || currentExerciseAt(workout, e.position)?.id !== e.id) continue;
      const next = setsFor(workout, e.id).find((s) => s.completedAt === null);
      if (next) open.add(next.id);
    }
    for (const id of open) onTimedSetCancelled(id);
    setRest(null);
    const done = apply((w) => fn(w, new Date()));
    if (done) onEnded(done);
  };

  const swap = (position: number, ex: ExerciseInfo, choice: SwapChoice) => {
    const before = currentExerciseAt(workout, position);
    apply((w) => swapExercise(w, position, ex, new Date(), { trackingType: choice.trackingType }));
    setSwapping(null);
    setTemplateNote(null);
    const templateId = workout.templateId;
    if (!choice.updateTemplate || !templateId || !before) return;
    // Never blocks the swap: the workout already changed; this only reports the outcome.
    updateTemplateAfterSwap(templateId, position, workout.templateExerciseIds?.[position], ex.id, choice.trackingType)
      .then(() => {
        apply((w) => ({
          ...w, templateExerciseIds: (w.templateExerciseIds ?? []).map((id, i) => (i === position ? ex.id : id)),
        }));
        setTemplateNote({ ok: true, text: "Saved workout updated." });
      })
      .catch((err: unknown) => setTemplateNote({ ok: false, text: err instanceof Error ? err.message : "Saved workout not updated." }));
  };

  return (
    <ScreenFrame
      title={workout.templateName ?? "Workout"}
      bottom={
        <div className="space-y-3">
          {rest && (
            <RestTimer
              endsAt={rest.endsAt}
              onAdjust={(d) => setRest((r) => (r ? adjust(r, d, Date.now()) : r))}
              onSkip={() => setRest(null)}
            />
          )}
          <FinishBar
            startedAt={Date.parse(workout.session.startedAt)}
            pausedMs={workout.session.pausedMs}
            paused={paused}
            pausedAt={paused && workout.pausedAt ? Date.parse(workout.pausedAt) : null}
            loggedSets={loggedSetCount(workout)}
            onPause={() => apply((w) => pauseSession(w, new Date()))}
            onResume={() => apply((w) => resumeSession(w, new Date()))}
            onFinish={() => end(finish)}
            onDiscard={() => end(abandon)}
          />
        </div>
      }
    >
    <div className="space-y-4 px-4 py-3">
      <header className="space-y-2">
        <div className="flex justify-end"><SyncStatusChip /></div>
        {wake.held && <p className="text-xs text-success">Screen stays on</p>}
        {wake.warning && (
          <button
            type="button"
            onClick={wake.retry}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-field bg-rest px-3 text-left text-sm text-warn"
          >
            <span>{wake.warning}</span>
            <span className="font-semibold underline">Tap to keep screen on</span>
          </button>
        )}
        {templateNote && (
          <p role={templateNote.ok ? "status" : "alert"} className={`rounded-field p-3 text-sm ${templateNote.ok ? "bg-chip text-ink" : "bg-danger-bg text-danger"}`}>
            {templateNote.text}
          </p>
        )}
        {storageFailed && (
          <p role="alert" className="rounded-field bg-danger-bg p-3 text-sm font-semibold text-danger">
            Not saved on this phone — keep this screen open
          </p>
        )}
      </header>

      {exercises.map((e) => (currentExerciseAt(workout, e.position)?.id !== e.id ? (
        // An exercise swapped out after some sets: its done sets stay on it, shown compactly.
        <p key={e.id} className="rounded-field bg-chip px-3 py-2 text-sm text-muted">
          {e.snapshot.name} — {doneLabel(setsFor(workout, e.id).filter((s) => s.completedAt).length)}
        </p>
      ) : (
        <ExercisePanel
          key={e.id}
          exercise={e}
          sets={setsFor(workout, e.id)}
          lastTime={e.snapshot.exerciseId ? lastSets[e.snapshot.exerciseId] : []}
          onLog={(patch) => log(e.id, patch)}
          onEdit={(setId, patch) => apply((w) => editSet(w, setId, patch, new Date()))}
          onUndo={(setId) => apply((w) => undoSet(w, setId, new Date()))}
          onAddSet={() => apply((w) => addSet(w, e.id, new Date()))}
          onSwap={() => setSwapping(e.position)}
        />
      )))}

      {swapTarget && (
        <SwapSheet
          currentName={swapTarget.snapshot.name}
          currentType={swapTarget.trackingType}
          canUpdateTemplate={!!workout.templateId}
          onClose={() => setSwapping(null)}
          onPick={(ex, choice) => swap(swapTarget.position, ex, choice)}
        />
      )}
    </div>
    </ScreenFrame>
  );
}
