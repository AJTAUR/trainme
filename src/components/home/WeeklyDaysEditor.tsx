"use client";

import { useState } from "react";
import { DAY_NAMES } from "@/components/WeekStrip";

export default function WeeklyDaysEditor({ initial, firstRun, saving, error, onSave }: {
  initial: number[]; firstRun: boolean; saving: boolean; error: string | null; onSave: (weekdays: number[]) => void;
}) {
  const [days, setDays] = useState<number[]>(initial);
  const toggle = (d: number) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));
  return (
    <section aria-label="Weekly days" className="rounded-xl bg-slate-900 p-3">
      <h2 className="text-base font-semibold">{firstRun ? "Choose your workout days" : "Weekly days"}</h2>
      <div className="mt-2 grid grid-cols-7 gap-1">
        {DAY_NAMES.map((n, i) => (
          <button
            key={n}
            type="button"
            aria-pressed={days.includes(i)}
            onClick={() => toggle(i)}
            className={`min-h-12 rounded-lg text-sm font-medium ${days.includes(i) ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300"}`}
          >
            {n}
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-slate-400">This applies from today onward; past days keep their old schedule.</p>
      {error && <p role="alert" className="mt-1 text-sm text-red-400">{error}</p>}
      <button
        type="button"
        disabled={saving || days.length === 0}
        onClick={() => onSave([...days].sort((a, b) => a - b))}
        className="mt-2 min-h-12 w-full rounded-lg bg-sky-600 font-semibold disabled:opacity-50"
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </section>
  );
}
