"use client";
import { useEffect, useState } from "react";
import { acquireWakeLock, type WakeLockHandle, type WakeLockState } from "@/lib/wakeLock";
import { elapsedMs, remainingMs, type Timer } from "@/lib/timer";

export const WAKE_WARNING = "Screen may lock during your workout";

const readClock = () => Date.now();

/**
 * Wall-clock `now` (epoch ms), refreshed on an interval, on visibilitychange visible,
 * and on focus. No ticking while `active` is false. Never counts ticks.
 * `key` identifies the inputs: when it changes, `now` is re-read synchronously
 * during render so the first rendered value is never stale.
 */
function useNow(active: boolean, tickMs: number, key: string): number {
  const [s, setS] = useState(() => ({ now: readClock(), key }));
  let now = s.now;
  if (s.key !== key) {
    now = readClock();
    setS({ now, key });
  }
  useEffect(() => {
    if (!active) return;
    const update = () => setS((p) => ({ key: p.key, now: readClock() }));
    const id = setInterval(update, tickMs);
    const onVis = () => { if (document.visibilityState === "visible") update(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", update);
    };
  }, [active, tickMs]);
  return now;
}

export function useTimer(timer: Timer | null, opts?: { tickMs?: number }): { remainingMs: number; done: boolean } {
  const endsAt = timer?.endsAt ?? null;
  const tickMs = opts?.tickMs ?? 250;
  // Tick only while not finished; `finished` derives from the freshest `now`.
  const [finished, setFinished] = useState(false);
  const now = useNow(endsAt !== null && !finished, tickMs, String(endsAt));
  const remaining = endsAt === null ? 0 : remainingMs({ endsAt }, now);
  const done = endsAt !== null && remaining <= 0;
  if (done !== finished) setFinished(done);
  return { remainingMs: remaining, done };
}

export function useWorkoutClock(startedAt: number, pausedMs: number, paused: boolean, opts?: { tickMs?: number }): number {
  const now = useNow(!paused, opts?.tickMs ?? 250, `${startedAt}|${pausedMs}|${paused}`);
  return elapsedMs(startedAt, pausedMs, now);
}

export function useWakeLock(active: boolean): { held: boolean; method: "api" | "video" | "none"; warning: string | null } {
  const [state, setState] = useState<WakeLockState>({ held: false, method: "none", acquiring: true });
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let handle: WakeLockHandle | null = null;
    let off: (() => void) | null = null;
    acquireWakeLock().then((h) => {
      if (cancelled) { h.release(); return; }
      handle = h;
      setState({ held: h.held, method: h.method, acquiring: h.acquiring });
      off = h.onChange((s) => setState(s));
    });
    return () => {
      cancelled = true;
      off?.();
      handle?.release();
      setState({ held: false, method: "none", acquiring: true });
    };
  }, [active]);
  // Warn only after an attempt has actually failed (never while acquiring/re-acquiring).
  const failed = active && !state.acquiring && !state.held && state.method === "none";
  return { held: state.held, method: state.method, warning: failed ? WAKE_WARNING : null };
}
