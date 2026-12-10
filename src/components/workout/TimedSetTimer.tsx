"use client";

import { useEffect, useState } from "react";
import { useTimer } from "@/hooks/useTimer";
import { formatRemaining } from "@/lib/timer";
import { beep, primeAudio } from "@/lib/workout/beep";
import { onTimedSetCancelled, onTimedSetStarted } from "@/lib/workout/timedSetHooks";

/**
 * Countdown state for one timed set. Running: `endsAt` is set. Paused: `endsAt`
 * is null and `remainingMs` holds what is left. `ranMs` + (now - `runStartedAt`)
 * is the time actually exercised; `plannedMs` is target plus +/-15 s adjustments.
 */
type Run = { setId: string; endsAt: number | null; remainingMs: number; runStartedAt: number | null; ranMs: number; plannedMs: number };

const STORE_KEY = "trainme.timedSet";

/**
 * Forgets the stored countdown (the workout ended) and returns its set id, if any,
 * so the caller can cancel its lock-screen alert.
 */
export function clearStoredTimedSet(): string | null {
  try {
    const r = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Run | null;
    localStorage.removeItem(STORE_KEY);
    return r && typeof r.setId === "string" ? r.setId : null;
  } catch {
    return null;
  }
}

function loadRun(setId: string): Run | null {
  try {
    const r = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as Run | null;
    return r && r.setId === setId ? r : null;
  } catch {
    return null;
  }
}
function storeRun(r: Run | null) {
  try {
    if (r) localStorage.setItem(STORE_KEY, JSON.stringify(r));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* private mode: in-memory only */ }
}

const btn = "flex min-h-12 min-w-12 items-center justify-center rounded-xl px-3 text-base font-semibold";

/**
 * Big countdown for the next timed set. Start primes audio (iOS needs a tap);
 * at zero it beeps and completes the set with the planned duration; Skip ends
 * it early and logs the time actually done.
 */
export function TimedSetTimer({ setId, setNumber, targetSec, label, onComplete }: {
  setId: string; setNumber: number; targetSec: number; label?: string; onComplete: (durationSec: number) => void;
}) {
  // Survives a reload / iOS killing the tab: the countdown is timestamp based.
  const [run, setRunState] = useState<Run | null>(() => (typeof window === "undefined" ? null : loadRun(setId)));
  const setRun = (r: Run | null) => { storeRun(r); setRunState(r); };
  const { remainingMs, done } = useTimer(run?.endsAt != null ? { endsAt: run.endsAt } : null, { tickMs: 200 });

  useEffect(() => {
    if (!done || !run || run.endsAt === null) return;
    beep();
    // App is on screen: the beep is the alert, so drop the push. Hidden/locked pages must keep it.
    // Known race: this cancel (sent at ~endsAt) can lose to QStash delivering at ceil(endsAt) seconds.
    // Failure mode is a duplicate beep + push, never a lost alert.
    if (typeof document !== "undefined" && document.visibilityState === "visible") onTimedSetCancelled(run.setId);
    storeRun(null);
    // Reaching zero is an external (clock) event: finishing the set here is intended.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRunState(null);
    onComplete(Math.round(run.plannedMs / 1000));
  }, [done, run, onComplete]);

  const start = () => {
    primeAudio();
    const now = Date.now();
    const r: Run = { setId, endsAt: now + targetSec * 1000, remainingMs: targetSec * 1000, runStartedAt: now, ranMs: 0, plannedMs: targetSec * 1000 };
    setRun(r);
    onTimedSetStarted(setId, r.endsAt!, label);
  };
  const pause = () => {
    if (!run || run.endsAt === null) return;
    const now = Date.now();
    setRun({ ...run, endsAt: null, remainingMs: Math.max(0, run.endsAt - now), runStartedAt: null, ranMs: run.ranMs + (now - (run.runStartedAt ?? now)) });
    onTimedSetCancelled(setId);
  };
  const resume = () => {
    if (!run) return;
    primeAudio();
    const now = Date.now();
    const r = { ...run, endsAt: now + run.remainingMs, runStartedAt: now };
    setRun(r);
    onTimedSetStarted(setId, r.endsAt, label);
  };
  const adjust = (deltaSec: number) => {
    if (!run) return;
    const now = Date.now();
    const left = run.endsAt !== null ? run.endsAt - now : run.remainingMs;
    const nextLeft = Math.max(0, left + deltaSec * 1000);
    const plannedMs = Math.max(0, run.plannedMs + (nextLeft - left));
    if (run.endsAt !== null) {
      const r = { ...run, endsAt: now + nextLeft, plannedMs };
      setRun(r);
      // No cancel first: the schedule replaces the old job server-side (a separate cancel could race it).
      onTimedSetStarted(setId, r.endsAt, label);
    } else {
      setRun({ ...run, remainingMs: nextLeft, plannedMs });
    }
  };
  const skip = () => {
    if (!run) return;
    const now = Date.now();
    const ranMs = run.ranMs + (run.runStartedAt !== null ? now - run.runStartedAt : 0);
    setRun(null);
    onTimedSetCancelled(setId);
    onComplete(Math.max(0, Math.round(ranMs / 1000)));
  };
  const cancel = () => {
    setRun(null);
    onTimedSetCancelled(setId);
  };

  const running = run?.endsAt != null;
  const left = run === null ? targetSec * 1000 : running ? remainingMs : run.remainingMs;

  return (
    <div className="rounded-xl bg-slate-800 p-3">
      <div className="text-center text-sm text-slate-400">Set {setNumber}{run && !running ? " · paused" : ""}</div>
      <div aria-label={`Time left, set ${setNumber}`} aria-live="off" className="text-center text-7xl font-bold tabular-nums leading-tight">
        {formatRemaining(left)}
      </div>
      {run === null ? (
        <button type="button" onClick={start} className={`${btn} mt-2 w-full bg-emerald-500 text-lg text-slate-900`}>
          Start set {setNumber}
        </button>
      ) : (
        <div className="mt-2 grid grid-cols-4 gap-2">
          <button type="button" onClick={() => adjust(-15)} className={`${btn} border border-slate-600`}>−15s</button>
          <button type="button" onClick={running ? pause : resume} className={`${btn} bg-white text-slate-900`}>
            {running ? "Pause" : "Resume"}
          </button>
          <button type="button" onClick={() => adjust(15)} className={`${btn} border border-slate-600`}>+15s</button>
          <button type="button" onClick={skip} className={`${btn} border border-slate-600`}>Skip</button>
          <button type="button" onClick={cancel} className="col-span-4 min-h-11 text-sm text-slate-400 underline">
            Reset without logging
          </button>
        </div>
      )}
    </div>
  );
}
