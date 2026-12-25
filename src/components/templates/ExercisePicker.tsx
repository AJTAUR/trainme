"use client";

import type { ReactNode } from "react";
import { ExerciseBrowser } from "@/components/ExerciseBrowser";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

/** Full-screen exercise search; `header` (e.g. swap options) renders above the search. */
export function ExercisePicker({ onPick, onClose, title = "Add exercise", header }: {
  onPick: (e: ExerciseSummary) => void; onClose: () => void; title?: string; header?: ReactNode;
}) {
  return (
    <div
      role="dialog" aria-modal="true" aria-label={title}
      className="fixed inset-0 z-[60] mx-auto flex max-w-[560px] flex-col bg-canvas"
      style={{ paddingLeft: "var(--safe-left)", paddingRight: "var(--safe-right)" }}
    >
      <div className="shrink-0 px-4 pb-2" style={{ paddingTop: "calc(var(--safe-top) + 8px)" }}>
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 className="truncate text-[22px] font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="min-h-11 min-w-11 rounded-full bg-chip px-4 font-semibold">Close</button>
        </div>
        {header}
      </div>
      <div className="page-body" style={{ paddingBottom: "calc(var(--safe-bottom) + 24px)" }}>
        <ExerciseBrowser onPick={onPick} stickyTop="0px" />
      </div>
    </div>
  );
}
