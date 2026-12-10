"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { acquireWakeLock, type WakeLockHandle, type WakeLockState } from "@/lib/wakeLock";
import { WAKE_WARNING } from "./useTimer";

/**
 * Screen wake lock for a running workout. Call `acquire()` from the Start tap
 * (a user gesture, so the iOS video fallback may play). While `active`, the lock
 * is also (re)acquired automatically, e.g. when resuming a workout after a reload;
 * it is released when `active` turns false or on unmount.
 */
export function useWorkoutWakeLock(active: boolean): {
  acquire: () => void; held: boolean; method: WakeLockState["method"]; warning: string | null;
} {
  const handle = useRef<Promise<WakeLockHandle> | null>(null);
  const [state, setState] = useState<WakeLockState>({ held: false, method: "none", acquiring: true });

  const acquire = useCallback(() => {
    if (handle.current) return;
    const p = acquireWakeLock();
    handle.current = p;
    void p.then((h) => {
      if (handle.current !== p) { h.release(); return; }
      setState({ held: h.held, method: h.method, acquiring: h.acquiring });
      h.onChange(setState);
    }).catch(() => setState({ held: false, method: "none", acquiring: false }));
  }, []);

  const release = useCallback(() => {
    const p = handle.current;
    handle.current = null;
    if (p) void p.then((h) => h.release()).catch(() => {});
    setState({ held: false, method: "none", acquiring: true });
  }, []);

  useEffect(() => {
    // Resume path (no gesture): Wake Lock API works; the video fallback may not.
    if (active) acquire();
    else if (handle.current) release();
  }, [active, acquire, release]);

  useEffect(() => release, [release]);

  const failed = active && !state.acquiring && !state.held && state.method === "none";
  return { acquire, held: state.held, method: state.method, warning: failed ? WAKE_WARNING : null };
}
