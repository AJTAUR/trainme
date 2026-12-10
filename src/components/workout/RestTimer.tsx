"use client";

import { useTimer } from "@/hooks/useTimer";
import { formatRemaining } from "@/lib/timer";

const btn = "flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-600 px-3 font-semibold";

/** Optional rest countdown (only shown when auto-rest is enabled). Timestamp based. */
export function RestTimer({ endsAt, onAdjust, onSkip }: { endsAt: number; onAdjust: (deltaSec: number) => void; onSkip: () => void }) {
  const { remainingMs, done } = useTimer({ endsAt });
  return (
    <div role="status" aria-label="Rest timer" className="fixed bottom-[calc(7rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-[calc(100%-1.5rem)] max-w-[calc(28rem-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-xl bg-sky-900 p-3 shadow-lg">
      <div className="flex-1">
        <div className="text-xs text-sky-200">{done ? "Rest done" : "Rest"}</div>
        <div className="text-3xl font-bold tabular-nums">{done ? "Go!" : formatRemaining(remainingMs)}</div>
      </div>
      {!done && <button type="button" onClick={() => onAdjust(-15)} className={btn}>−15s</button>}
      {!done && <button type="button" onClick={() => onAdjust(15)} className={btn}>+15s</button>}
      <button type="button" onClick={onSkip} className={btn}>{done ? "Close" : "Skip"}</button>
    </div>
  );
}
