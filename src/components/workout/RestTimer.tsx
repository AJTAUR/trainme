"use client";

import { useEffect } from "react";
import { useTimer } from "@/hooks/useTimer";
import { beep } from "@/lib/workout/beep";
import { formatRemaining } from "@/lib/timer";

const btn = "flex min-h-11 min-w-11 items-center justify-center rounded-field border border-line px-3 font-semibold";

/**
 * Optional rest countdown (only shown when auto-rest is enabled). Timestamp based.
 * Beeps at zero (audio is primed by the set-logging tap). Rendered in the
 * ScreenFrame bottom bar, just above the FinishBar.
 */
export function RestTimer({ endsAt, onAdjust, onSkip }: { endsAt: number; onAdjust: (deltaSec: number) => void; onSkip: () => void }) {
  const { remainingMs, done } = useTimer({ endsAt });
  useEffect(() => { if (done) beep(); }, [done]);
  return (
    <div role="status" aria-label="Rest timer" className="flex items-center gap-2 rounded-card bg-goal p-3 text-goal-ink">
      <div className="flex-1">
        <div className="text-xs text-goal-ink">{done ? "Rest done" : "Rest"}</div>
        <div className="text-3xl font-bold tabular-nums">{done ? "Go!" : formatRemaining(remainingMs)}</div>
      </div>
      {!done && <button type="button" onClick={() => onAdjust(-15)} className={btn}>−15s</button>}
      {!done && <button type="button" onClick={() => onAdjust(15)} className={btn}>+15s</button>}
      <button type="button" onClick={onSkip} className={btn}>{done ? "Close" : "Skip"}</button>
    </div>
  );
}
