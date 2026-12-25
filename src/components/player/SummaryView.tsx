"use client";

import { useEffect, useState } from "react";
import { FlameIcon, NoteIcon } from "@/components/icons";
import { formatDuration } from "@/lib/timer";
import type { WorkoutSummary } from "@/lib/workout/summary";

const nf = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-card bg-surface p-4 text-center shadow-soft">
      <p className="text-[28px] font-bold tabular-nums leading-8">{value}</p>
      <p className="mt-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{label}</p>
    </div>
  );
}

/** "Workout complete": time (pauses taken out), sets, volume, the streak, and a note. */
export function SummaryView({ summary, name, note, onNote }: {
  summary: WorkoutSummary; name: string; note: string; onNote: (t: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [streak, setStreak] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/streak")
      .then((r) => (r.ok ? (r.json() as Promise<{ current?: number }>) : null))
      .then((s) => { if (alive && s && typeof s.current === "number") setStreak(s.current); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-3 pt-6" data-testid="summary">
      <div className="text-center">
        <h2 className="text-[30px] font-bold leading-9 tracking-tight">Workout complete</h2>
        <p className="mt-1 text-[16px] text-muted">{name}</p>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Time" value={formatDuration(summary.activeMs)} />
        <Stat label={summary.setsDone === 1 ? "Set" : "Sets"} value={String(summary.setsDone)} />
        <Stat label={`Volume ${summary.unit === "lb" ? "lbs" : "kg"}`} value={nf.format(summary.volume)} />
      </div>
      {summary.setsSkipped > 0 && <p className="text-center text-[15px] text-muted">{summary.setsSkipped} {summary.setsSkipped === 1 ? "set was" : "sets were"} skipped and not counted.</p>}
      <div className="flex items-center justify-center gap-2 rounded-card bg-goal p-3 text-goal-ink">
        <FlameIcon size={22} weight="fill" className="text-flame" />
        <p className="text-[16px] font-semibold">
          {summary.setsDone === 0
            ? "No sets were logged, so this workout will not count toward your streak."
            : streak === null ? "Finish to add today to your streak." : `Streak is ${streak} now. Finish to count today.`}
        </p>
      </div>
      {summary.setsDone > 0 && (adding || note ? (
        <label className="block space-y-1">
          <span className="text-[14px] font-semibold text-muted">Workout note</span>
          <textarea
            value={note} onChange={(e) => onNote(e.target.value)} rows={3} maxLength={500} placeholder="How did it go?" autoFocus
            className="w-full rounded-field border border-line bg-surface p-3 text-[17px]"
          />
        </label>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mx-auto flex min-h-11 items-center gap-2 rounded-full bg-chip px-5 font-semibold"><NoteIcon size={20} />Add note</button>
      ))}
    </div>
  );
}
