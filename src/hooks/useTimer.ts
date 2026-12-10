"use client";
import { useEffect, useState } from "react";
import { acquireWakeLock, type WakeLockHandle } from "@/lib/wakeLock";
import { elapsedMs, remainingMs, type Timer } from "@/lib/timer";

export const WAKE_WARNING = "Screen may lock during your workout";

/**
 * Wall-clock `now` (epoch ms), refreshed on an interval, on visibilitychange visible,
 * and on focus. No ticking while `active` is false. Never counts ticks.
 */
function useNow(active: boolean, tickMs: number, resetKey: unknown): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const update = () => setNow(Date.now());
    const sync = setTimeout(update, 0); // resync when inputs change
    if (!active) return () => clearTimeout(sync);
    const id = setInterval(update, tickMs);
    const onVis = () => { if (document.visibilityState === "visible") update(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", update);
    return () => {
      clearTimeout(sync);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", update);
    };
  }, [active, tickMs, resetKey]);
  return now;
}

export function useTimer(timer: Timer | null, opts?: { tickMs?: number }): { remainingMs: number; done: boolean } {
  const tickMs = opts?.tickMs ?? 250;
  const endsAt = timer?.endsAt ?? null;
  const [active, setActive] = useState(endsAt !== null);
  const now = useNow(active, tickMs, endsAt);
  const remaining = endsAt === null ? 0 : remainingMs({ endsAt }, now);
  const done = endsAt !== null && remaining <= 0;
  const shouldTick = endsAt !== null && !done;
  if (active !== shouldTick) setActive(shouldTick);
  return { remainingMs: remaining, done };
}

export function useWorkoutClock(startedAt: number, pausedMs: number, paused: boolean, opts?: { tickMs?: number }): number {
  const now = useNow(!paused, opts?.tickMs ?? 250, `${startedAt}|${pausedMs}|${paused}`);
  return elapsedMs(startedAt, pausedMs, now);
}

export function useWakeLock(active: boolean): { held: boolean; method: "api" | "video" | "none"; warning: string | null } {
  const [state, setState] = useState<{ held: boolean; method: "api" | "video" | "none" }>({ held: false, method: "none" });
  const [acquired, setAcquired] = useState(false);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let handle: WakeLockHandle | null = null;
    let off: (() => void) | null = null;
    acquireWakeLock().then((h) => {
      if (cancelled) { h.release(); return; }
      handle = h;
      setAcquired(true);
      setState({ held: h.held, method: h.method });
      off = h.onChange((s) => setState(s));
    });
    return () => {
      cancelled = true;
      off?.();
      handle?.release();
      setAcquired(false);
      setState({ held: false, method: "none" });
    };
  }, [active]);
  return { ...state, warning: active && acquired && state.method === "none" ? WAKE_WARNING : null };
}
