"use client";

import { useState } from "react";
import {
  ChevronDownIcon, ChevronUpIcon, InfoIcon, ListIcon, NoteIcon, PauseIcon, PlayIcon, SettingsIcon, SkipBackIcon, SkipForwardIcon,
} from "@/components/icons";

const round = "flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-chip text-ink active:bg-line disabled:opacity-40";
const small = "flex h-12 flex-1 items-center justify-center rounded-full bg-chip text-ink active:bg-line disabled:opacity-40";

/**
 * Bottom control row (above the home indicator): back, pause/resume, outline and the big primary
 * button. The chevron opens a second row: notes, info, skip set, player settings.
 */
export function Controls({ primaryLabel, primaryDisabled, paused, canPause, onPrimary, onPrevious, onPause, onOutline, onNotes, onInfo, onSkip, onSettings }: {
  primaryLabel: string; primaryDisabled?: boolean; paused: boolean; canPause: boolean;
  onPrimary: () => void; onPrevious: () => void; onPause: () => void; onOutline: () => void;
  onNotes: () => void; onInfo: () => void; onSkip: () => void; onSettings: () => void;
}) {
  const [more, setMore] = useState(false);
  return (
    <div className="space-y-2" data-testid="player-controls">
      <button
        type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} aria-label={more ? "Fewer controls" : "More controls"}
        className="mx-auto -mb-1 flex h-11 w-16 items-center justify-center rounded-full text-muted active:bg-chip"
      >
        {more ? <ChevronDownIcon size={22} /> : <ChevronUpIcon size={22} />}
      </button>
      {more && (
        <div className="flex gap-2" role="group" aria-label="More controls">
          <button type="button" className={small} onClick={onNotes} aria-label="Notes"><NoteIcon size={24} /></button>
          <button type="button" className={small} onClick={onInfo} aria-label="Exercise info"><InfoIcon size={24} /></button>
          <button type="button" className={small} onClick={onSkip} aria-label="Skip set"><SkipForwardIcon size={24} /></button>
          <button type="button" className={small} onClick={onSettings} aria-label="Player settings"><SettingsIcon size={24} /></button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <button type="button" className={round} onClick={onPrevious} aria-label="Previous step"><SkipBackIcon size={26} weight="fill" /></button>
        <button type="button" className={round} onClick={onPause} disabled={!canPause} aria-label={paused ? "Resume" : "Pause"}>
          {paused ? <PlayIcon size={26} weight="fill" /> : <PauseIcon size={26} weight="fill" />}
        </button>
        <button type="button" className={round} onClick={onOutline} aria-label="Outline"><ListIcon size={26} /></button>
        <button
          type="button" onClick={onPrimary} disabled={primaryDisabled}
          className="h-14 min-w-0 flex-1 whitespace-nowrap rounded-full bg-primary px-3 text-[17px] font-bold text-primary-ink active:opacity-90 disabled:opacity-50"
        >
          {primaryLabel}
        </button>
      </div>
    </div>
  );
}
