import type { ActiveWorkout } from "@/lib/sync/types";
import { logSetById, setForStep, skipSetById, type SetStatus } from "./playSession";
import type { PlayStep } from "./sections";
import type { SetPatch } from "./session";

/**
 * The workout player as a pure state machine over the play queue (sections.ts / playSession.ts).
 *
 * idle -> (getReady, timed sets only) -> work -> rest -> idle on the next set ... -> done.
 * Everything is timestamp based: a countdown is a length (`durationMs`) plus the time already run
 * (`elapsedBeforeMs` + now - `runStartedAt`), so pausing is exact and the state survives a reload
 * or a killed app as plain JSON. `stepIndex` is always the set the player is looking at or about to
 * do (during rest: the NEXT set; after the last set: the last set, phase "done").
 *
 * Functions return the new state plus `effects` for the caller to carry out: log or skip a set
 * (applyEffects does it on a session, at the time the thing really happened) and cues (beep /
 * vibrate). Nothing here touches the clock, storage or the DOM.
 */

export type Phase = "idle" | "getReady" | "work" | "rest" | "done";

export type PlayerState = {
  stepIndex: number;
  phase: Phase;
  /** Countdown length (getReady, timed work, rest). null: open ended (idle, done, reps work). */
  durationMs: number | null;
  /** Time run before `runStartedAt` (pauses and +/-15s adjustments never lose it). */
  elapsedBeforeMs: number;
  /** Epoch ms the clock last (re)started; null while paused or when nothing is running. */
  runStartedAt: number | null;
  paused: boolean;
  /** The 10 second warning was given for this set. */
  warned: boolean;
  /** A timed set ran to 0 and is waiting for Complete Set (auto-end off); the cue was given. */
  ended: boolean;
};

export type PlayerSettings = {
  /** Seconds of "get ready" before a timed set; 0 starts it at once. */
  getReadySec: number;
  /** Rest after a set, in seconds. */
  restSec: number;
  /** Rest between the exercises of one round of a superset (0: none). */
  supersetRestSec: number;
  /** A timed set that reaches 0 completes itself. */
  autoEndTimed: boolean;
  /** Rest between sets on/off. */
  restEnabled: boolean;
  /** Beep (and buzz) with 10 seconds left on a timed set. */
  warnAtTen: boolean;
  /** Vibrate on cues where the device can. */
  haptics: boolean;
};

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  getReadySec: 5, restSec: 60, supersetRestSec: 0, autoEndTimed: true, restEnabled: true, warnAtTen: true, haptics: true,
};

export type CueKind = "warn" | "end" | "go" | "rest-end";
export type Effect =
  | { type: "log"; stepIndex: number; patch: SetPatch; at: number }
  | { type: "skip"; stepIndex: number; at: number }
  | { type: "cue"; kind: CueKind };

export type Result = { state: PlayerState; effects: Effect[] };
export type StatusOf = (stepIndex: number) => SetStatus;

const WARN_MS = 10_000;
const idleAt = (stepIndex: number, paused = false): PlayerState => ({
  stepIndex, phase: "idle", durationMs: null, elapsedBeforeMs: 0, runStartedAt: null, paused, warned: false, ended: false,
});

const handled = (s: SetStatus) => s === "done" || s === "skipped";

/** The first step not done or skipped (a fresh or resumed workout), or "done" when none is left. */
export function initPlayer(queue: PlayStep[], statusOf: StatusOf): PlayerState {
  if (!queue.length) return { ...idleAt(0), phase: "done" };
  const first = queue.findIndex((_, i) => !handled(statusOf(i)));
  return first === -1 ? { ...idleAt(queue.length - 1), phase: "done" } : idleAt(first);
}

export function elapsedOf(s: PlayerState, now: number): number {
  return s.elapsedBeforeMs + (s.runStartedAt !== null ? Math.max(0, now - s.runStartedAt) : 0);
}

/** Milliseconds left of a countdown phase, or null when the phase has no countdown. */
export function remainingOf(s: PlayerState, now: number): number | null {
  return s.durationMs === null ? null : Math.max(0, s.durationMs - elapsedOf(s, now));
}

const COUNTS_DOWN: Phase[] = ["getReady", "work", "rest"];

/** The state with the clock running from `at`. */
function running(s: PlayerState, at: number): PlayerState {
  return { ...s, paused: false, runStartedAt: at };
}

function beginWork(stepIndex: number, queue: PlayStep[], at: number): PlayerState {
  const step = queue[stepIndex];
  const timed = step.kind === "timed";
  return running({
    ...idleAt(stepIndex), phase: "work", durationMs: timed ? (step.targets.durationSec ?? 30) * 1000 : null,
  }, at);
}

/** Start Set: get ready (timed sets, if set up) or straight into the work. Tapping it during get-ready skips it. */
export function startSet(s: PlayerState, queue: PlayStep[], cfg: PlayerSettings, now: number): Result {
  if (s.phase === "done" || s.phase === "rest" || s.phase === "work") return { state: s, effects: [] };
  const step = queue[s.stepIndex];
  if (!step) return { state: s, effects: [] };
  if (s.phase === "idle" && step.kind === "timed" && cfg.getReadySec > 0) {
    return { state: running({ ...idleAt(s.stepIndex), phase: "getReady", durationMs: cfg.getReadySec * 1000 }, now), effects: [] };
  }
  return { state: beginWork(s.stepIndex, queue, now), effects: s.phase === "getReady" ? [{ type: "cue", kind: "go" }] : [] };
}

/** The next set to play after `from` (not done, not skipped), or -1. */
function nextAfter(from: number, queue: PlayStep[], status: StatusOf): number {
  for (let i = from + 1; i < queue.length; i++) if (!handled(status(i))) return i;
  return -1;
}

/** Rest between `from` and `next`, in ms (0: none). */
function restMs(from: PlayStep, next: PlayStep, cfg: PlayerSettings): number {
  const inRound = from.rounds > 1 && next.sectionIndex === from.sectionIndex && next.round === from.round && next.itemIndex !== from.itemIndex;
  const sec = inRound ? cfg.supersetRestSec : cfg.restEnabled ? cfg.restSec : 0;
  return Math.max(0, sec) * 1000;
}

/** After the set at `index` finished at `at`: rest, the next set, or done. */
function afterSet(index: number, queue: PlayStep[], cfg: PlayerSettings, at: number, paused: boolean, status: StatusOf, withRest: boolean): PlayerState {
  const next = nextAfter(index, queue, (i) => (i === index ? "done" : status(i)));
  if (next === -1) return { ...idleAt(index, paused), phase: "done" };
  const ms = withRest ? restMs(queue[index], queue[next], cfg) : 0;
  if (ms <= 0) return idleAt(next, paused);
  const rest: PlayerState = { ...idleAt(next, paused), phase: "rest", durationMs: ms };
  return paused ? rest : running(rest, at);
}

/**
 * Moves time forward to `now`: ends countdowns that reached 0 (at the moment they really ended, so a
 * long absence still lands on the right state), gives the 10 second warning. Does nothing while paused.
 */
export function tick(s: PlayerState, queue: PlayStep[], cfg: PlayerSettings, now: number, status: StatusOf): Result {
  const effects: Effect[] = [];
  let cur = s;
  for (let guard = 0; guard < 8; guard++) {
    if (cur.paused || cur.runStartedAt === null || cur.durationMs === null || !COUNTS_DOWN.includes(cur.phase)) break;
    const left = cur.durationMs - elapsedOf(cur, now);
    if (left > 0) {
      if (cur.phase === "work" && cfg.warnAtTen && !cur.warned && left <= WARN_MS && cur.durationMs > WARN_MS) {
        effects.push({ type: "cue", kind: "warn" });
        cur = { ...cur, warned: true };
      }
      break;
    }
    const endAt = cur.runStartedAt + (cur.durationMs - cur.elapsedBeforeMs);
    if (cur.phase === "getReady") {
      effects.push({ type: "cue", kind: "go" });
      cur = beginWork(cur.stepIndex, queue, endAt);
    } else if (cur.phase === "work") {
      if (!cfg.autoEndTimed) {
        if (!cur.ended) { effects.push({ type: "cue", kind: "end" }); cur = { ...cur, ended: true }; }
        break;
      }
      effects.push({ type: "log", stepIndex: cur.stepIndex, patch: { durationSec: Math.round(cur.durationMs / 1000) }, at: endAt });
      effects.push({ type: "cue", kind: "end" });
      cur = afterSet(cur.stepIndex, queue, cfg, endAt, false, status, true);
    } else {
      effects.push({ type: "cue", kind: "rest-end" });
      cur = idleAt(cur.stepIndex);
    }
  }
  return { state: cur, effects };
}

/** Complete Set: logs `patch` (a timed set logs the seconds actually done), then rest / next set / done. */
export function completeSet(s: PlayerState, queue: PlayStep[], cfg: PlayerSettings, now: number, patch: SetPatch, status: StatusOf): Result {
  if (s.phase !== "work") return { state: s, effects: [] };
  const step = queue[s.stepIndex];
  const logged: SetPatch = step.kind === "timed" && patch.durationSec === undefined
    ? { ...patch, durationSec: Math.max(0, Math.round(elapsedOf(s, now) / 1000)) }
    : patch;
  return {
    state: afterSet(s.stepIndex, queue, cfg, now, s.paused, status, true),
    effects: [{ type: "log", stepIndex: s.stepIndex, patch: logged, at: now }],
  };
}

/** Skip Set: recorded as skipped, no rest. */
export function skipSet(s: PlayerState, queue: PlayStep[], cfg: PlayerSettings, now: number, status: StatusOf): Result {
  if (s.phase === "done" || s.phase === "rest") return { state: s, effects: [] };
  return {
    state: afterSet(s.stepIndex, queue, cfg, now, s.paused, status, false),
    effects: [{ type: "skip", stepIndex: s.stepIndex, at: now }],
  };
}

export function pausePlayer(s: PlayerState, now: number): PlayerState {
  if (s.paused) return s;
  return { ...s, paused: true, elapsedBeforeMs: elapsedOf(s, now), runStartedAt: null };
}

export function resumePlayer(s: PlayerState, now: number): PlayerState {
  if (!s.paused) return s;
  const clock = s.phase !== "idle" && s.phase !== "done";
  return { ...s, paused: false, runStartedAt: clock ? now : null };
}

/** +/- seconds on a countdown (get ready, a timed set, rest); never below 0 left. Works while paused. */
export function adjustTimer(s: PlayerState, deltaSec: number, now: number): PlayerState {
  if (s.durationMs === null || !COUNTS_DOWN.includes(s.phase)) return s;
  const elapsed = elapsedOf(s, now);
  const left = Math.max(0, s.durationMs - elapsed);
  const nextLeft = Math.max(0, left + deltaSec * 1000);
  return {
    ...s, durationMs: elapsed + nextLeft,
    warned: s.phase === "work" && nextLeft > WARN_MS ? false : s.warned, ended: nextLeft > 0 ? false : s.ended,
  };
}

/** Skip the rest: the next set, waiting for Start. */
export function skipRest(s: PlayerState): PlayerState {
  return s.phase === "rest" ? idleAt(s.stepIndex, s.paused) : s;
}

/** The step before the one shown (during rest: the set just done, to redo it); from the summary: the last set. */
export function previousStep(s: PlayerState, queue: PlayStep[]): PlayerState {
  if (s.phase === "done") return idleAt(Math.min(s.stepIndex, queue.length - 1), s.paused);
  return idleAt(Math.max(0, s.stepIndex - 1), s.paused);
}

/** Go to any step (done ones included: they can be redone). A set in progress is dropped, not logged. */
export function jumpTo(s: PlayerState, index: number, queue: PlayStep[]): PlayerState {
  return idleAt(Math.min(Math.max(0, index), Math.max(0, queue.length - 1)), s.paused);
}

/** Carries out log/skip effects on the session, stamped with the time they happened. */
export function applyEffects(w: ActiveWorkout, queue: PlayStep[], effects: Effect[]): ActiveWorkout {
  let cur = w;
  for (const e of effects) {
    if (e.type === "cue") continue;
    const step = queue[e.stepIndex];
    const set = step && setForStep(cur, step);
    if (!set) continue;
    cur = e.type === "log" ? logSetById(cur, set.id, e.patch, new Date(e.at)) : skipSetById(cur, set.id, new Date(e.at));
  }
  return cur;
}
