"use client";

import { CloseIcon, RepeatIcon } from "@/components/icons";
import type { Phase } from "@/lib/workout/player";
import type { PlayStep } from "@/lib/workout/sections";
import { headerPosition, stateLabel } from "@/lib/workout/targetLine";

const TONE: Record<Phase | "paused", string> = {
  idle: "bg-chip text-ink",
  getReady: "bg-rest text-warn",
  work: "bg-primary text-primary-ink",
  rest: "bg-goal text-goal-ink",
  done: "bg-success text-white",
  paused: "bg-ink text-white",
};

/** Band under the status bar: the state on the left, the position ("Set 1/2", or round + set) on the right. */
export function PlayerHeader({ phase, paused, step, onQuit }: { phase: Phase; paused: boolean; step: PlayStep; onQuit: () => void }) {
  const shown = paused && phase !== "idle" && phase !== "done" ? "paused" : phase;
  const pos = headerPosition(step);
  return (
    <div className={`mx-3 mt-1 flex h-14 shrink-0 items-center gap-1 rounded-card pl-2 pr-4 text-[17px] font-bold ${TONE[shown]}`} data-testid="player-header">
      <button type="button" onClick={onQuit} aria-label="Quit workout" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-black/10 active:bg-black/20"><CloseIcon size={20} weight="bold" /></button>
      <span role="status" aria-live="polite" className="flex-1 pl-2">{stateLabel(phase, paused)}</span>
      <span className="flex items-center gap-1.5 tabular-nums" aria-label={pos.round ? `Round ${pos.round}, ${pos.set}` : pos.set}>
        {pos.round && (
          <>
            <RepeatIcon size={18} weight="bold" aria-hidden />
            <span>{pos.round}</span>
            <span aria-hidden className="opacity-60">-</span>
          </>
        )}
        <span>{pos.set}</span>
      </span>
    </div>
  );
}
