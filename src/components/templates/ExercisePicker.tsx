"use client";

import type { ReactNode } from "react";
import { ExerciseBrowser } from "@/components/ExerciseBrowser";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

/** Full-screen exercise search; `header` (e.g. swap options) renders above the search. */
export function ExercisePicker({ onPick, onClose, title = "Add exercise", header }: {
  onPick: (e: ExerciseSummary) => void; onClose: () => void; title?: string; header?: ReactNode;
}) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[60] mx-auto max-w-md overflow-y-auto bg-slate-900 px-4 pb-6 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="min-h-11 min-w-11 rounded-lg border border-slate-600 px-4">Close</button>
      </div>
      {header}
      <ExerciseBrowser onPick={onPick} />
    </div>
  );
}
