"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { WAKE_WARNING } from "@/hooks/useTimer";
import { loadActiveSession } from "@/lib/sync/localStore";
import { acquireWakeLock, type WakeLockHandle, type WakeLockState } from "@/lib/wakeLock";
import { isStale } from "@/lib/workout/session";

export type WakeLockControl = {
  held: boolean;
  method: WakeLockState["method"];
  /** Set when a workout is running but neither the API nor the video fallback holds. */
  warning: string | null;
  /**
   * Mark a workout as running. `fromGesture`: called inside a tap, so (re)acquire
   * now even if a handle exists but is not holding (iOS video fallback needs a tap).
   * Otherwise only acquires if nothing is held or in flight (resume path).
   */
  activate: (fromGesture: boolean) => void;
  /** Call from a tap on the warning: releases and re-acquires inside the gesture. */
  retry: () => void;
  /** Workout finished or abandoned: release the lock. */
  stop: () => void;
};

const noop = () => {};
const Ctx = createContext<WakeLockControl>({ held: false, method: "none", warning: null, activate: noop, retry: noop, stop: noop });

export const useWakeLockControl = () => useContext(Ctx);

const IDLE: WakeLockState = { held: false, method: "none", acquiring: true };

/**
 * Root-level owner of the screen wake lock, so it stays held while a workout is
 * active across tab/route changes (the workout screen unmounting does not release it).
 */
export function WakeLockProvider({ children }: { children: React.ReactNode }) {
  const handle = useRef<Promise<WakeLockHandle> | null>(null);
  const held = useRef(false);
  const [active, setActive] = useState(false);
  const [state, setState] = useState<WakeLockState>(IDLE);

  const apply = useCallback((s: WakeLockState) => { held.current = s.held; setState(s); }, []);

  const release = useCallback(() => {
    const p = handle.current;
    handle.current = null;
    held.current = false;
    if (p) void p.then((h) => h.release()).catch(() => {});
  }, []);

  const acquire = useCallback((force: boolean) => {
    if (handle.current && (!force || held.current)) return;
    release();
    const p = acquireWakeLock();
    handle.current = p;
    apply(IDLE);
    void p.then((h) => {
      if (handle.current !== p) { h.release(); return; }
      apply({ held: h.held, method: h.method, acquiring: h.acquiring });
      h.onChange((s) => { if (handle.current === p) apply(s); });
    }).catch(() => { if (handle.current === p) apply({ held: false, method: "none", acquiring: false }); });
  }, [apply, release]);

  const activate = useCallback((fromGesture: boolean) => {
    setActive(true);
    acquire(fromGesture);
  }, [acquire]);
  const retry = useCallback(() => activate(true), [activate]);
  const stop = useCallback(() => {
    setActive(false);
    release();
    apply(IDLE);
  }, [apply, release]);

  // App (re)load on any route with an open workout: take the lock again (no gesture: API path).
  useEffect(() => {
    let cancelled = false;
    loadActiveSession()
      .then((w) => { if (!cancelled && w && !isStale(w, new Date())) activate(false); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [activate]);

  useEffect(() => release, [release]);

  const failed = active && !state.acquiring && !state.held && state.method === "none";
  const value = useMemo<WakeLockControl>(() => ({
    held: active && state.held, method: state.method, warning: failed ? WAKE_WARNING : null, activate, retry, stop,
  }), [active, state, failed, activate, retry, stop]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
