"use client";

import { useState } from "react";
import { DAY_NAMES } from "@/components/WeekStrip";

export default function WeeklyDaysEditor({ initial, firstRun, saving, error, onSave }: {
  initial: number[]; firstRun: boolean; saving: boolean; error: string | null; onSave: (weekdays: number[]) => void;
}) {
  const [days, setDays] = useState<number[]>(initial);
  const toggle = (d: number) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));
  return (
    <section aria-label="Weekly days" className="rounded-card bg-surface p-4 shadow-soft">
      <h2 className="text-[17px] font-semibold">{firstRun ? "Choose your workout days" : "Weekly days"}</h2>
      <div className="mt-3 grid grid-cols-7 gap-1.5">
        {DAY_NAMES.map((n, i) => (
          <button
            key={n}
            type="button"
            aria-pressed={days.includes(i)}
            onClick={() => toggle(i)}
            className={`min-h-12 rounded-field text-[13px] font-semibold ${days.includes(i) ? "bg-primary text-primary-ink" : "bg-chip text-muted"}`}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">This applies from today onward; past days keep their old schedule.</p>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <button
        type="button"
        disabled={saving || days.length === 0}
        onClick={() => onSave([...days].sort((a, b) => a - b))}
        className={`mt-3 min-h-12 w-full rounded-field font-semibold disabled:opacity-50 ${firstRun ? "bg-primary text-primary-ink" : "bg-chip text-ink"}`}
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </section>
  );
}
