"use client";

import { useState } from "react";
import type { TrackingType } from "@/db/schema";
import type { SessionSetRow } from "@/lib/sync/types";
import { formatDuration } from "@/lib/timer";
import { parseWeightInput } from "@/lib/units";
import type { SetPatch } from "@/lib/workout/session";

const parseReps = (raw: string): number | null => (/^\d{1,4}$/.test(raw.trim()) ? Number(raw.trim()) : null);

function Stepper({ label, less, more, value, step, decimal, onCommit }: {
  label: string; less: string; more: string; value: number | null; step: number; decimal: boolean;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null ? "" : String(value));
  const commit = () => {
    if (draft === null) return;
    const n = decimal ? parseWeightInput(draft) : parseReps(draft);
    setDraft(null);
    if (n !== null && n !== value) onCommit(n);
  };
  const nudge = (d: number) => {
    const next = Math.max(0, Math.round(((value ?? 0) + d) * 100) / 100);
    if (next !== value) onCommit(next);
  };
  const btn = "flex min-h-11 min-w-11 items-center justify-center rounded-field bg-chip text-xl font-semibold active:bg-line";
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label={less} onClick={() => nudge(-step)} className={btn}>−</button>
      <input
        aria-label={label}
        inputMode={decimal ? "decimal" : "numeric"}
        enterKeyHint="done"
        autoComplete="off"
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        className="h-11 w-16 rounded-field border border-line bg-canvas text-center text-lg tabular-nums"
      />
      <button type="button" aria-label={more} onClick={() => nudge(step)} className={btn}>+</button>
    </div>
  );
}

/** One set: reps/weight steppers (actual, defaulting to target) or the timed duration. */
export function SetRow({ set, trackingType, targetDurationSec, onEdit, onUndo }: {
  set: SessionSetRow;
  trackingType: TrackingType;
  targetDurationSec?: number;
  onEdit: (patch: SetPatch) => void;
  /** Un-complete a mis-tapped set. */
  onUndo: () => void;
}) {
  const done = set.completedAt !== null;
  const n = set.setNumber;
  const timed = trackingType === "timed";
  const weighted = trackingType === "weighted_reps" || trackingType === "assisted";
  return (
    <li className={`flex items-center gap-2 rounded-field px-2 py-1 ${done ? "bg-success/10" : ""}`}>
      <span className="w-12 shrink-0 text-sm text-muted">Set {n}</span>
      {timed ? (
        <span className="flex-1 text-lg tabular-nums">
          {done && set.durationSec !== null ? formatDuration(set.durationSec * 1000) : formatDuration((targetDurationSec ?? 0) * 1000)}
          {!done && <span className="ml-1 text-sm text-muted">target</span>}
        </span>
      ) : (
        <div className="flex flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <Stepper
            label={`Set ${n} reps`} less={`Fewer reps, set ${n}`} more={`More reps, set ${n}`}
            value={set.actualReps ?? set.targetReps} step={1} decimal={false}
            onCommit={(v) => onEdit({ actualReps: v })}
          />
          {weighted && (
            <div className="flex items-center gap-1">
              <Stepper
                label={`Set ${n} weight (${set.unit})`} less={`Less weight, set ${n}`} more={`More weight, set ${n}`}
                value={set.actualWeight ?? set.targetWeight} step={set.unit === "kg" ? 2 : 5} decimal
                onCommit={(v) => onEdit({ actualWeight: v })}
              />
              <span className="text-sm text-muted">{set.unit}</span>
            </div>
          )}
        </div>
      )}
      {done && (
        <div className="flex shrink-0 items-center gap-1">
          <span className="rounded bg-success px-2 py-0.5 text-xs font-semibold text-white">Done</span>
          <button
            type="button"
            aria-label={`Undo set ${n}`}
            onClick={onUndo}
            className="min-h-11 min-w-11 rounded-field border border-line px-2 text-xs font-semibold"
          >
            Undo
          </button>
        </div>
      )}
    </li>
  );
}
