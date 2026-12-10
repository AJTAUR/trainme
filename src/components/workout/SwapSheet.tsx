"use client";

import { useState } from "react";
import type { TrackingType } from "@/db/schema";
import { ExercisePicker } from "@/components/templates/ExercisePicker";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import { TRACKING_OPTIONS } from "@/lib/templateItemDefaults";

export type SwapChoice = { trackingType: TrackingType; updateTemplate: boolean };

/**
 * Full-screen exercise search (name, muscle, equipment) for swapping one exercise in this workout.
 * "Track as" defaults to the old exercise's type; "Also change this exercise in my saved workout"
 * is off by default (shown only when the workout came from a saved one).
 */
export function SwapSheet({ currentName, currentType, canUpdateTemplate, onPick, onClose }: {
  currentName: string;
  currentType: TrackingType;
  canUpdateTemplate: boolean;
  onPick: (e: ExerciseSummary, choice: SwapChoice) => void;
  onClose: () => void;
}) {
  const [trackingType, setTrackingType] = useState<TrackingType>(currentType);
  const [updateTemplate, setUpdateTemplate] = useState(false);
  const header = (
    <div className="mb-3 space-y-2">
      <div role="group" aria-label="Track as" className="flex gap-1">
        {TRACKING_OPTIONS.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={trackingType === t.value}
            onClick={() => setTrackingType(t.value)}
            className={`min-h-11 flex-1 rounded-lg border text-sm ${trackingType === t.value ? "border-white bg-white text-slate-900" : "border-slate-600 text-slate-200"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {canUpdateTemplate && (
        <label className="flex min-h-11 items-center gap-3 text-sm text-slate-200">
          <input
            type="checkbox"
            checked={updateTemplate}
            onChange={(e) => setUpdateTemplate(e.target.checked)}
            className="h-5 w-5 accent-emerald-500"
          />
          Also change this exercise in my saved workout
        </label>
      )}
    </div>
  );
  return (
    <ExercisePicker
      title={`Swap ${currentName}`}
      header={header}
      onPick={(e) => onPick(e, { trackingType, updateTemplate })}
      onClose={onClose}
    />
  );
}
