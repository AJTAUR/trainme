"use client";

import { useMemo, useState } from "react";
import ScreenFrame from "@/components/shell/ScreenFrame";
import { SwapSheet, type SwapChoice } from "@/components/workout/SwapSheet";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { Unit } from "@/lib/units";
import type { ActiveWorkout } from "@/lib/sync/types";
import { formatDuration, formatRemaining } from "@/lib/timer";
import { primeAudio } from "@/lib/workout/beep";
import { isFavorite, toggleFavorite } from "@/lib/workout/favorites";
import type { PlayerSettings } from "@/lib/workout/player";
import { savePlayerSettings } from "@/lib/workout/playerSettings";
import {
  editExerciseTargets, mediaOf, noteSetById, roundTargetsOf, rowForStep, setForStep, setsAt, setStatusOf,
} from "@/lib/workout/playSession";
import { formatSetLine } from "@/lib/workout/sections";
import { abandon, finish, loggedSetCount, swapExercise } from "@/lib/workout/session";
import { summarize, withWorkoutNote } from "@/lib/workout/summary";
import { updateTemplateAfterSwap } from "@/lib/workout/templateSwap";
import { CompleteSetSheet } from "./CompleteSetSheet";
import { Controls } from "./Controls";
import { EditSetsSheet } from "./EditSetsSheet";
import { ExerciseStage } from "./ExerciseStage";
import { HistorySheet } from "./HistorySheet";
import { InfoSheet } from "./InfoSheet";
import { NotesSheet } from "./NotesSheet";
import { OutlineSheet } from "./OutlineSheet";
import { PlayerHeader } from "./PlayerHeader";
import { PlayerSettingsSheet } from "./PlayerSettingsSheet";
import { QuitSheet } from "./QuitSheet";
import { RestView } from "./RestView";
import { SummaryView } from "./SummaryView";
import { useLastSets } from "./useLastSets";
import { usePlayer } from "./usePlayer";

type Apply = (fn: (w: ActiveWorkout) => ActiveWorkout) => ActiveWorkout | null;
type Sheet = "outline" | "info" | "history" | "settings" | "notes" | "quit" | "complete" | "swap" | "edit" | null;

type Props = {
  workout: ActiveWorkout;
  apply: Apply;
  storageFailed: boolean;
  wake: { held: boolean; warning: string | null; retry: () => void; activate: (fromGesture: boolean) => void };
  unit: Unit;
  settings: PlayerSettings;
  onSettings: (s: PlayerSettings) => void;
  onRestSec: (n: number) => void;
  /** The workout ended (saved or discarded). */
  onEnded: (w: ActiveWorkout) => void;
};

const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

/** The workout player: one set at a time, full screen, safe-area aware. */
export function Player({ workout, apply, storageFailed, wake, unit, settings, onSettings, onRestSec, onEnded }: Props) {
  const api = usePlayer(workout, apply, settings);
  const { state, step, queue } = api;
  const [sheet, setSheet] = useState<Sheet>(null);
  const [editPos, setEditPos] = useState<number | null>(null);
  const [, setFavTick] = useState(0);
  const [note, setNote] = useState("");
  const [templateNote, setTemplateNote] = useState<{ ok: boolean; text: string } | null>(null);

  const row = rowForStep(workout, step)!;
  const set = setForStep(workout, step);
  const exerciseId = row.snapshot.exerciseId ?? row.snapshot.name;
  const lastSets = useLastSets(queue.map((s) => rowForStep(workout, s)?.snapshot.exerciseId).filter((x): x is string => !!x));
  const favorite = isFavorite(exerciseId);

  const phase = state.phase;
  const timed = step.kind === "timed";
  const targetLine = formatSetLine(step.targets, unit) || "Your pace";
  const logged = loggedSetCount(workout);
  const summary = useMemo(() => summarize(workout, unit, api.now), [workout, unit, api.now]);

  const end = (fn: (w: ActiveWorkout, now: Date) => ActiveWorkout) => {
    api.cancelScheduled();
    const done = apply((w) => fn(note ? withWorkoutNote(w, note, new Date()) : w, new Date()));
    if (done) onEnded(done);
  };

  const primeTap = () => { primeAudio(); wake.activate(true); };
  const primary = (() => {
    if (state.paused && phase !== "idle" && phase !== "done") return { label: "Resume Set", run: () => api.togglePause() };
    switch (phase) {
      case "idle": case "getReady": return { label: "Start Set", run: () => { primeTap(); api.start(); } };
      case "work": return { label: "Complete Set", run: () => { primeAudio(); if (timed) api.complete(); else setSheet("complete"); } };
      case "rest": return { label: "Skip Rest", run: () => api.skipRest() };
      default: return { label: "Finish", run: () => end(finish) };
    }
  })();

  const timerText = (() => {
    if (phase === "getReady" || (phase === "work" && api.remainingMs !== null)) return formatRemaining(api.remainingMs ?? 0);
    if (phase === "work") return formatDuration(api.elapsedMs);
    return timed ? formatDuration((step.targets.durationSec ?? 0) * 1000) : "0:00";
  })();
  const timerLabel = phase === "getReady" ? "Time until start" : phase === "work" && !timed ? "Time on this set" : timed ? "Time left" : "Time on this set";

  const swap = (ex: ExerciseSummary, choice: SwapChoice) => {
    const pos = step.exerciseIndex;
    const templateId = workout.templateId;
    const oldId = workout.templateExerciseIds?.[pos];
    apply((w) => swapExercise(w, pos, ex, new Date(), { trackingType: choice.trackingType }));
    setSheet(null);
    setTemplateNote(null);
    if (!choice.updateTemplate || !templateId) return;
    updateTemplateAfterSwap(templateId, pos, oldId, ex.id, choice.trackingType)
      .then(() => {
        apply((w) => ({ ...w, templateExerciseIds: (w.templateExerciseIds ?? []).map((id, i) => (i === pos ? ex.id : id)) }));
        setTemplateNote({ ok: true, text: "Saved workout updated." });
      })
      .catch((err: unknown) => setTemplateNote({ ok: false, text: err instanceof Error ? err.message : "Saved workout not updated." }));
  };

  const editRow = editPos === null ? undefined : queue.find((s) => s.exerciseIndex === editPos);
  const editExercise = editRow ? rowForStep(workout, editRow) : undefined;
  const editStarted = editPos === null ? true : setsAt(workout, editPos).some((s) => setStatusOf(s) !== "pending");
  const openEdit = (pos: number) => { setEditPos(pos); setSheet("edit"); };

  const lastFor = lastSets[exerciseId]?.[step.setIndex];
  const nextMedia = mediaOf(row);

  const bottom = phase === "done" ? (
    <div className="space-y-2" data-testid="player-controls">
      <div className="grid grid-cols-[auto_1fr] gap-2.5">
        <button type="button" onClick={() => api.previous()} className="min-h-14 rounded-full border border-line px-6 text-[17px] font-semibold">Back</button>
        <button type="button" onClick={primary.run} className="min-h-14 rounded-full bg-primary text-[18px] font-bold text-primary-ink">Finish</button>
      </div>
    </div>
  ) : (
    <Controls
      primaryLabel={primary.label} paused={state.paused} canPause={phase === "getReady" || phase === "work" || phase === "rest" || state.paused}
      onPrimary={primary.run} onPrevious={() => api.previous()} onPause={() => api.togglePause()}
      onOutline={() => setSheet("outline")} onNotes={() => setSheet("notes")} onInfo={() => setSheet("info")}
      onSkip={() => api.skip()} onSettings={() => setSheet("settings")}
    />
  );

  return (
    <ScreenFrame bare bottom={bottom}>
      <div className="flex min-h-full flex-col">
        <PlayerHeader phase={phase} paused={state.paused} step={step} onQuit={() => setSheet("quit")} />
        {(wake.warning || storageFailed || templateNote) && (
          <div className="space-y-1 px-3 pt-2">
            {wake.warning && (
              <button type="button" onClick={wake.retry} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-field bg-rest px-3 text-left text-sm text-warn">
                <span>{wake.warning}</span><span className="font-semibold underline">Tap to keep screen on</span>
              </button>
            )}
            {storageFailed && <p role="alert" className="rounded-field bg-danger-bg p-3 text-sm font-semibold text-danger">Not saved on this phone. Keep this screen open.</p>}
            {templateNote && <p role={templateNote.ok ? "status" : "alert"} className={`rounded-field p-3 text-sm ${templateNote.ok ? "bg-chip" : "bg-danger-bg text-danger"}`}>{templateNote.text}</p>}
          </div>
        )}

        {phase === "done" ? (
          <SummaryView summary={summary} name={workout.templateName ?? "Workout"} note={note} onNote={setNote} />
        ) : phase === "rest" ? (
          <RestView
            remainingMs={api.remainingMs ?? 0} totalMs={state.durationMs ?? 0} paused={state.paused}
            next={nextMedia} nextLine={targetLine} onAdjust={(d) => api.adjust(d)}
          />
        ) : (
          <ExerciseStage
            media={mediaOf(row)} mediaKey={exerciseId} targetLine={targetLine} note={row.snapshot.note}
            timerText={timerText} timerLabel={timerLabel} favorite={favorite}
            canSwap={phase === "idle"} onSwap={() => setSheet("swap")} onEdit={() => openEdit(step.exerciseIndex)}
            onHistory={() => setSheet("history")}
            onFavorite={() => { toggleFavorite(exerciseId); setFavTick((n) => n + 1); }}
          />
        )}
      </div>

      {sheet === "outline" && (
        <OutlineSheet workout={workout} queue={queue} current={state.stepIndex} unit={unit} onJump={(i) => api.jump(i)} onEdit={(p) => openEdit(p)} onClose={() => setSheet(null)} />
      )}
      {sheet === "info" && (
        <InfoSheet exerciseId={exerciseId} name={row.snapshot.name} muscles={row.snapshot.muscles} tip={row.snapshot.note} onClose={() => setSheet(null)} />
      )}
      {sheet === "history" && <HistorySheet exerciseId={exerciseId} name={row.snapshot.name} unit={unit} onClose={() => setSheet(null)} />}
      {sheet === "settings" && (
        <PlayerSettingsSheet
          settings={settings} canVibrate={canVibrate()} onClose={() => setSheet(null)} onRestSec={onRestSec}
          onChange={(s) => { savePlayerSettings(s); onSettings(s); }}
        />
      )}
      {sheet === "notes" && (
        <NotesSheet
          name={row.snapshot.name} templateNote={row.snapshot.note} setNumber={step.setIndex + 1}
          initial={set && set.note && setStatusOf(set) !== "skipped" ? set.note : ""} canNote={!!set && setStatusOf(set) !== "skipped"}
          onSave={(t) => { if (set) apply((w) => noteSetById(w, set.id, t, new Date())); setSheet(null); }} onClose={() => setSheet(null)}
        />
      )}
      {sheet === "quit" && (
        <QuitSheet loggedSets={logged} onResume={() => setSheet(null)} onSave={() => end(finish)} onDiscard={() => end(abandon)} />
      )}
      {sheet === "complete" && set && (
        <CompleteSetSheet
          title={`${row.snapshot.name}, set ${step.setIndex + 1}`}
          initialReps={step.targets.reps ?? lastFor?.actualReps ?? 10}
          initialWeight={set.targetWeight ?? lastFor?.actualWeight ?? 0}
          unit={set.unit}
          showWeight={set.targetWeight !== null || row.trackingType === "weighted_reps" || (lastFor?.actualWeight ?? 0) > 0}
          onClose={() => setSheet(null)}
          onDone={(reps, weight) => { setSheet(null); api.complete({ actualReps: reps, actualWeight: weight }); }}
        />
      )}
      {sheet === "swap" && (
        <SwapSheet
          currentName={row.snapshot.name} currentType={row.trackingType} canUpdateTemplate={!!workout.templateId}
          onClose={() => setSheet(null)} onPick={swap}
        />
      )}
      {sheet === "edit" && editRow && editExercise && editPos !== null && (
        <EditSetsSheet
          name={editExercise.snapshot.name} timed={editExercise.trackingType === "timed"} unit={unit}
          initial={roundTargetsOf(queue, editPos)} canChangeCount={editRow.rounds === 1 && !editStarted}
          onClose={() => setSheet(null)}
          onApply={(sets) => { apply((w) => editExerciseTargets(w, editPos, sets, new Date())); setSheet(null); }}
        />
      )}
    </ScreenFrame>
  );
}
