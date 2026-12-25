"use client";

import { ExerciseMedia } from "@/components/ExerciseMedia";
import { formatRemaining } from "@/lib/timer";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import { TargetLine } from "./TargetLine";

type Media = Pick<ExerciseSummary, "name" | "primaryMuscles" | "imageUrls" | "mediaUrl">;

const R = 86;
const C = 2 * Math.PI * R;
const adj = "flex min-h-12 min-w-16 items-center justify-center rounded-full bg-chip px-4 text-[17px] font-bold active:bg-line disabled:opacity-40";

/** Rest: a big countdown ring with -15 / +15, and what comes next. */
export function RestView({ remainingMs, totalMs, paused, next, nextLine, onAdjust }: {
  remainingMs: number; totalMs: number; paused: boolean; next: Media; nextLine: string; onAdjust: (deltaSec: number) => void;
}) {
  const fraction = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-3 px-4 pb-2 pt-4" data-testid="rest-view">
      <div className="flex min-h-0 flex-1 items-center justify-center gap-3">
        <button type="button" className={adj} onClick={() => onAdjust(-15)} aria-label="Subtract 15 seconds">−15s</button>
        <div className="relative h-[200px] w-[200px] shrink-0" role="timer" aria-label="Rest time left">
          <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" aria-hidden>
            <circle cx="100" cy="100" r={R} fill="none" stroke="var(--chip)" strokeWidth="14" />
            <circle
              cx="100" cy="100" r={R} fill="none" stroke="var(--accent)" strokeWidth="14" strokeLinecap="round"
              strokeDasharray={C} strokeDashoffset={C * (1 - fraction)} className="rest-ring"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[48px] font-bold tabular-nums leading-none" data-testid="player-timer">{formatRemaining(remainingMs)}</span>
            <span className="mt-1 text-[14px] font-semibold uppercase tracking-wide text-muted">{paused ? "Paused" : "Rest"}</span>
          </div>
        </div>
        <button type="button" className={adj} onClick={() => onAdjust(15)} aria-label="Add 15 seconds">+15s</button>
      </div>
      <section aria-label="Up next" className="flex w-full items-center gap-3 rounded-card bg-surface p-3 shadow-soft">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-field">
          <ExerciseMedia exercise={next} className="h-full w-full" eager />
        </div>
        <div className="min-w-0">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">Up next</p>
          <p className="truncate text-[18px] font-bold">{next.name}</p>
          <TargetLine line={nextLine} className="truncate text-[15px] text-muted" />
        </div>
      </section>
    </div>
  );
}
