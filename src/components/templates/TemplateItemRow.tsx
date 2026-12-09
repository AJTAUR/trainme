"use client";

import { ExerciseMedia } from "@/components/ExerciseMedia";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import { parseWeightInput } from "@/lib/units";
import type { TemplateItem } from "@/lib/templates";
import { itemWithType, type UiTrackingType } from "@/lib/templateItemDefaults";

const TYPES: { value: UiTrackingType; label: string }[] = [
  { value: "weighted_reps", label: "Weighted" },
  { value: "bodyweight_reps", label: "Bodyweight" },
  { value: "timed", label: "Timed" },
];

const btn = "min-h-11 min-w-11 rounded-lg border border-slate-600 text-lg disabled:opacity-40";
const field = "min-h-11 w-20 rounded-lg border border-slate-600 bg-slate-800 px-2 text-center text-base";

function Stepper({ label, value, min, max, onChange }: { label: string; value: number | undefined; min: number; max: number; onChange: (v: number) => void }) {
  const v = value ?? min;
  return (
    <div className="flex items-center gap-1">
      <span className="w-14 text-sm text-slate-400">{label}</span>
      <button type="button" aria-label={`Decrease ${label}`} className={btn} disabled={v <= min} onClick={() => onChange(v - 1)}>−</button>
      <input
        aria-label={label}
        inputMode="numeric"
        value={value ?? ""}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (e.target.value !== "" && Number.isInteger(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
        className={field}
      />
      <button type="button" aria-label={`Increase ${label}`} className={btn} disabled={v >= max} onClick={() => onChange(v + 1)}>+</button>
    </div>
  );
}

type Props = {
  item: TemplateItem;
  exercise: ExerciseSummary | undefined;
  first: boolean;
  last: boolean;
  onChange: (item: TemplateItem) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
};

export function TemplateItemRow({ item, exercise, first, last, onChange, onMove, onRemove }: Props) {
  const name = exercise?.name ?? item.exerciseId;
  const set = (patch: Partial<TemplateItem>) => onChange({ ...item, ...patch });
  const showReps = item.trackingType === "weighted_reps" || item.trackingType === "bodyweight_reps" || item.trackingType === "assisted";
  const showWeight = item.trackingType === "weighted_reps" || item.trackingType === "assisted";
  const showDuration = item.trackingType === "timed";
  return (
    <li className="space-y-2 rounded-lg border border-slate-700 p-2">
      <div className="flex items-center gap-2">
        <ExerciseMedia
          exercise={exercise ?? { name, primaryMuscles: [], imageUrls: [], mediaUrl: null }}
          className="h-14 w-14 shrink-0"
        />
        <p className="min-w-0 flex-1 truncate font-medium">{name}</p>
        <button type="button" aria-label={`Move ${name} up`} className={btn} disabled={first} onClick={() => onMove(-1)}>↑</button>
        <button type="button" aria-label={`Move ${name} down`} className={btn} disabled={last} onClick={() => onMove(1)}>↓</button>
        <button type="button" aria-label={`Remove ${name}`} className={`${btn} text-red-400`} onClick={onRemove}>✕</button>
      </div>
      <div role="group" aria-label="Tracking type" className="flex gap-1">
        {TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={item.trackingType === t.value}
            onClick={() => item.trackingType !== t.value && onChange(itemWithType(item.exerciseId, t.value, item.unit, item.sets))}
            className={`min-h-11 flex-1 rounded-lg border text-sm ${item.trackingType === t.value ? "border-white bg-white text-slate-900" : "border-slate-600"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <Stepper label="Sets" value={item.sets} min={1} max={20} onChange={(sets) => set({ sets })} />
      {showReps && <Stepper label="Reps" value={item.reps} min={1} max={200} onChange={(reps) => set({ reps })} />}
      {showDuration && <Stepper label="Secs" value={item.durationSec} min={1} max={7200} onChange={(durationSec) => set({ durationSec })} />}
      {showWeight && (
        <div className="flex items-center gap-1">
          <span className="w-14 text-sm text-slate-400">Weight</span>
          <input
            key={item.trackingType}
            aria-label="Weight"
            inputMode="decimal"
            defaultValue={item.weight ?? ""}
            placeholder="0"
            onChange={(e) => {
              if (e.target.value.trim() === "") return set({ weight: undefined });
              const w = parseWeightInput(e.target.value);
              if (w !== null) set({ weight: w });
            }}
            className={field}
          />
          <span className="text-sm text-slate-400">{item.unit}</span>
        </div>
      )}
    </li>
  );
}
