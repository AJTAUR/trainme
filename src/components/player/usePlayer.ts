"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ActiveWorkout } from "@/lib/sync/types";
import { playCue } from "@/lib/workout/cues";
import {
  adjustTimer, completeSet, elapsedOf, initPlayer, jumpTo, pausePlayer, previousStep, remainingOf, resumePlayer,
  skipRest, skipSet, startSet, tick, applyEffects, type Effect, type PlayerSettings, type PlayerState, type Result, type StatusOf,
} from "@/lib/workout/player";
import { playQueueOf, setForStep, stepStatus } from "@/lib/workout/playSession";
import type { PlayStep } from "@/lib/workout/sections";
import { pauseSession, resumeSession, type SetPatch } from "@/lib/workout/session";
import { onTimedSetCancelled, onTimedSetStarted } from "@/lib/workout/timedSetHooks";

type Apply = (fn: (w: ActiveWorkout) => ActiveWorkout) => ActiveWorkout | null;

/** Wall clock that re-reads on an interval while `active` (and when the app comes back to the foreground). */
function useClock(active: boolean, tickMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const update = () => setNow(Date.now());
    update();
    const id = setInterval(update, tickMs);
    const onVis = () => { if (document.visibilityState === "visible") update(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", update);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", update); };
  }, [active, tickMs]);
  return now;
}

const clamp = (s: PlayerState, queue: PlayStep[]): PlayerState =>
  queue.length && s.stepIndex >= queue.length ? { ...s, stepIndex: queue.length - 1 } : s;

export type PlayerApi = {
  queue: PlayStep[];
  state: PlayerState;
  step: PlayStep;
  now: number;
  /** Seconds-resolution countdown left, or null (no countdown). */
  remainingMs: number | null;
  elapsedMs: number;
  statusOf: StatusOf;
  /** Another set can be played after the shown one. */
  start: () => void;
  complete: (patch?: SetPatch) => void;
  skip: () => void;
  togglePause: () => void;
  adjust: (deltaSec: number) => void;
  skipRest: () => void;
  previous: () => void;
  jump: (index: number) => void;
  /** The workout is ending: cancel the lock-screen alert of a timed set that is counting down. */
  cancelScheduled: () => void;
};

/**
 * Connects the pure player (lib/workout/player.ts) to the running session: every transition is
 * saved with the workout (local-first, `player` is a local-only field), so a reload resumes the
 * same step and timers. Also: the tick that ends countdowns, cues (beep, buzz), and the lock-screen
 * push for a timed set that is counting down.
 */
export function usePlayer(workout: ActiveWorkout, apply: Apply, cfg: PlayerSettings, onCue?: (kind: string) => void): PlayerApi {
  const queue = useMemo(() => playQueueOf(workout), [workout]);
  const statusOf = useCallback<StatusOf>((i) => (queue[i] ? stepStatus(workout, queue[i]) : "pending"), [workout, queue]);
  const state = useMemo(() => clamp(workout.player ?? initPlayer(queue, statusOf), queue), [workout.player, queue, statusOf]);
  const cfgRef = useRef(cfg);
  useEffect(() => { cfgRef.current = cfg; });
  const cueRef = useRef(onCue);
  useEffect(() => { cueRef.current = onCue; });

  /** One transition: computed from the freshest workout, saved with it, cues played after. */
  const act = useCallback((run: (s: PlayerState, q: PlayStep[], st: StatusOf, now: number, c: PlayerSettings) => Result, also?: (w: ActiveWorkout, now: Date) => ActiveWorkout) => {
    const now = Date.now();
    let effects: Effect[] = [];
    apply((w) => {
      const q = playQueueOf(w);
      const st: StatusOf = (i) => (q[i] ? stepStatus(w, q[i]) : "pending");
      const s = clamp(w.player ?? initPlayer(q, st), q);
      const r = run(s, q, st, now, cfgRef.current);
      effects = r.effects;
      if (r.state === s && !r.effects.length && !also && w.player) return w;
      let next = applyEffects(w, q, r.effects);
      if (also) next = also(next, new Date(now));
      return { ...next, player: r.state };
    });
    for (const e of effects) if (e.type === "cue") { playCue(e.kind, cfgRef.current.haptics); cueRef.current?.(e.kind); }
  }, [apply]);

  // Save the starting position once, so a reload before the first tap still agrees.
  useEffect(() => {
    if (!workout.player) act((s) => ({ state: s, effects: [] }));
  }, [workout.player, act]);

  const counting = (state.phase === "getReady" || state.phase === "work" || state.phase === "rest") && state.durationMs !== null && !state.paused;
  const clockOn = counting || (state.phase === "work" && !state.paused) || state.phase === "done";
  const now = useClock(clockOn);

  // Ends countdowns that reached 0; also right at load (a reload long after a timed set ended).
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => act((s, q, st, t, c) => tick(s, q, c, t, st)), 250);
    const onWake = () => { if (document.visibilityState === "visible") act((s, q, st, t, c) => tick(s, q, c, t, st)); };
    document.addEventListener("visibilitychange", onWake);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onWake); };
  }, [counting, act]);
  useEffect(() => { act((s, q, st, t, c) => tick(s, q, c, t, st)); }, [act]);

  // Lock-screen alert for a timed set that is counting down (replaced on +/-15, cancelled on pause or leaving).
  const step = queue[state.stepIndex] ?? queue[queue.length - 1];
  const timedSetId = state.phase === "work" && step?.kind === "timed" && !state.paused && state.durationMs !== null && step
    ? setForStep(workout, step)?.id ?? null : null;
  const endsAt = timedSetId && state.runStartedAt !== null && state.durationMs !== null
    ? state.runStartedAt + (state.durationMs - state.elapsedBeforeMs) : null;
  const label = step ? (workout.exercises.find((e) => e.id === setForStep(workout, step)?.sessionExerciseId)?.snapshot.name ?? "Timed set") : "";
  const scheduled = useRef<{ setId: string; endsAt: number } | null>(null);
  useEffect(() => {
    const prev = scheduled.current;
    if (timedSetId && endsAt !== null) {
      if (!prev || prev.setId !== timedSetId || prev.endsAt !== endsAt) {
        // A new end time for the same set replaces the old job on the server; no cancel first.
        if (prev && prev.setId !== timedSetId) onTimedSetCancelled(prev.setId);
        onTimedSetStarted(timedSetId, endsAt, label);
        scheduled.current = { setId: timedSetId, endsAt };
      }
      return;
    }
    if (prev) {
      scheduled.current = null;
      // Ran out while the app is in view: the beep was the alert. Hidden or locked: let the push fire.
      const ranOut = Date.now() >= prev.endsAt - 500;
      if (!(ranOut && document.visibilityState !== "visible")) onTimedSetCancelled(prev.setId);
    }
  }, [timedSetId, endsAt, label]);

  const api: PlayerApi = {
    queue, state, step, now,
    remainingMs: remainingOf(state, now),
    elapsedMs: elapsedOf(state, now),
    statusOf,
    start: () => act((s, q, _st, t, c) => startSet(s, q, c, t)),
    complete: (patch = {}) => act((s, q, st, t, c) => completeSet(s, q, c, t, patch, st)),
    skip: () => act((s, q, st, t, c) => skipSet(s, q, c, t, st)),
    togglePause: () => {
      if (state.paused) act((s, _q, _st, t) => ({ state: resumePlayer(s, t), effects: [] }), (w, t) => resumeSession(w, t));
      else act((s, _q, _st, t) => ({ state: pausePlayer(s, t), effects: [] }), (w, t) => pauseSession(w, t));
    },
    adjust: (d) => act((s, _q, _st, t) => ({ state: adjustTimer(s, d, t), effects: [] })),
    skipRest: () => act((s) => ({ state: skipRest(s), effects: [] })),
    previous: () => act((s, q) => ({ state: previousStep(s, q), effects: [] })),
    jump: (i) => act((s, q) => ({ state: jumpTo(s, i, q), effects: [] })),
    cancelScheduled: () => { const p = scheduled.current; scheduled.current = null; if (p) onTimedSetCancelled(p.setId); },
  };
  return api;
}
