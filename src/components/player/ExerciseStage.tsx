"use client";

import { ExerciseMedia } from "@/components/ExerciseMedia";
import { ClockIcon, HeartIcon, HistoryIcon, NoteIcon } from "@/components/icons";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import { TargetLine } from "./TargetLine";

type Media = Pick<ExerciseSummary, "name" | "primaryMuscles" | "imageUrls" | "mediaUrl">;

const pill = "inline-flex min-h-11 items-center rounded-full bg-chip px-5 text-[16px] font-semibold text-ink active:bg-line";
const roundBtn = "flex h-11 w-11 items-center justify-center rounded-full bg-chip text-ink active:bg-line";

/**
 * The exercise being played: its visual on a clean background, the target line (numbers in the
 * accent color), the name, Swap / Edit, the timer with the history and favorite buttons.
 */
export function ExerciseStage({ media, mediaKey, targetLine, note, timerText, timerLabel, favorite, canSwap, onSwap, onEdit, onHistory, onFavorite }: {
  media: Media; mediaKey: string; targetLine: string; note?: string; timerText: string; timerLabel: string;
  favorite: boolean; canSwap: boolean; onSwap: () => void; onEdit: () => void; onHistory: () => void; onFavorite: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-2 pt-3" data-testid="exercise-stage">
      <div className="min-h-[140px] flex-1 overflow-hidden rounded-card bg-surface shadow-soft">
        <ExerciseMedia key={mediaKey} exercise={media} className="h-full w-full !rounded-none !bg-surface" eager />
      </div>
      <TargetLine line={targetLine} className="text-center text-[19px] leading-snug" />
      <h2 className="line-clamp-2 text-center text-[28px] font-bold leading-8 tracking-tight">{media.name}</h2>
      {note && (
        <p className="mx-auto flex max-w-full items-center gap-1.5 rounded-full bg-chip px-3 py-1 text-[14px] text-ink">
          <NoteIcon size={16} className="shrink-0" /><span className="truncate">{note}</span>
        </p>
      )}
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-2">
          {canSwap && <button type="button" onClick={onSwap} className={pill}>Swap</button>}
          <button type="button" onClick={onEdit} className={pill}>Edit</button>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onHistory} aria-label="Last results" className={roundBtn}><HistoryIcon size={22} /></button>
          <button type="button" onClick={onFavorite} aria-label={favorite ? "Remove from favorites" : "Add to favorites"} aria-pressed={favorite} className={roundBtn}>
            <HeartIcon size={22} weight={favorite ? "fill" : "regular"} className={favorite ? "text-flame" : ""} />
          </button>
        </div>
      </div>
      <div className="flex items-center justify-center gap-2 text-ink" aria-label={timerLabel} role="timer">
        <ClockIcon size={22} className="text-muted" />
        <span className="text-[32px] font-bold tabular-nums leading-9" data-testid="player-timer">{timerText}</span>
      </div>
    </div>
  );
}
