"use client";

import { useState } from "react";
import { useWorkoutClock } from "@/hooks/useTimer";
import { elapsedMs, formatDuration } from "@/lib/timer";

type Props = {
  startedAt: number;
  pausedMs: number;
  paused: boolean;
  /** Epoch ms the current pause began (freezes the clock while paused). */
  pausedAt: number | null;
  loggedSets: number;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  onDiscard: () => void;
};

const big = "flex min-h-12 items-center justify-center rounded-xl px-4 text-base font-semibold";

/** Fixed bottom bar (thumb zone): total workout clock, Pause/Resume, Finish with a confirm dialog. */
export function FinishBar({ startedAt, pausedMs, paused, pausedAt, loggedSets, onPause, onResume, onFinish, onDiscard }: Props) {
  const running = useWorkoutClock(startedAt, pausedMs, paused);
  const shown = paused && pausedAt !== null ? elapsedMs(startedAt, pausedMs, pausedAt) : running;
  const [confirming, setConfirming] = useState(false);
  const none = loggedSets === 0;

  return (
    <>
      <div className="fixed bottom-[calc(3rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-full max-w-md -translate-x-1/2 items-center gap-2 border-t border-slate-700 bg-slate-900/95 p-3 backdrop-blur">
        <div className="min-w-0 flex-1">
          <div className="text-xs text-slate-400">{paused ? "Paused" : "Workout time"}</div>
          <div aria-label="Workout time" className="text-2xl font-bold tabular-nums">{formatDuration(shown)}</div>
        </div>
        <button type="button" onClick={paused ? onResume : onPause} className={`${big} border border-slate-600`}>
          {paused ? "Resume" : "Pause"}
        </button>
        <button type="button" onClick={() => setConfirming(true)} className={`${big} bg-white text-slate-900`}>
          Finish
        </button>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60" onClick={() => setConfirming(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="finish-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-t-2xl bg-slate-800 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <h2 id="finish-title" className="text-lg font-semibold">Finish workout?</h2>
            {none ? (
              <p className="text-slate-300">
                No sets logged yet. It will be saved as abandoned and does not count toward your streak.
              </p>
            ) : (
              <p className="text-slate-300">
                {loggedSets} {loggedSets === 1 ? "set" : "sets"} logged in {formatDuration(shown)}.
              </p>
            )}
            <button
              type="button"
              onClick={() => { setConfirming(false); onFinish(); }}
              className={`${big} w-full ${none ? "bg-amber-500 text-slate-900" : "bg-emerald-500 text-slate-900"}`}
            >
              {none ? "Save as abandoned" : "Finish workout"}
            </button>
            {!none && (
              <button
                type="button"
                onClick={() => { setConfirming(false); onDiscard(); }}
                className={`${big} w-full border border-red-500 text-red-300`}
              >
                Discard (save as abandoned)
              </button>
            )}
            <button type="button" onClick={() => setConfirming(false)} className={`${big} w-full border border-slate-600`}>
              Keep going
            </button>
          </div>
        </div>
      )}
    </>
  );
}
