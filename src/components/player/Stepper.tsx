"use client";

import { useState } from "react";
import { MinusIcon, PlusIcon } from "@/components/icons";
import { parseWeightInput } from "@/lib/units";

/**
 * A number with big -/+ buttons. Buttons move by `step` (whole numbers); a decimal can be typed
 * when `decimals` is set. Calls onChange with a valid number only.
 */
export function Stepper({ label, value, onChange, step = 1, min = 0, max = 9999, unit, decimals = false, stepFor }: {
  label: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; unit?: string;
  decimals?: boolean; stepFor?: (current: number, direction: 1 | -1) => number;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? String(Number(value.toFixed(2)));
  const move = (dir: 1 | -1) => {
    setText(null);
    const s = stepFor ? stepFor(value, dir) : step;
    const next = Math.round((value + dir * s) * 100) / 100;
    onChange(Math.min(max, Math.max(min, decimals ? next : Math.round(next))));
  };
  const btn = "flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-chip text-ink active:bg-line disabled:opacity-40";
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={btn} aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => move(-1)}><MinusIcon size={20} weight="bold" /></button>
      <label className="flex min-w-0 flex-1 flex-col items-center">
        <span className="text-[13px] font-semibold uppercase tracking-wide text-muted">{label}</span>
        <span className="relative">
          <input
            inputMode={decimals ? "decimal" : "numeric"} aria-label={label}
            value={shown}
            onChange={(e) => {
              const raw = e.target.value;
              setText(raw);
              const n = decimals ? parseWeightInput(raw) : /^\d+$/.test(raw.trim()) ? Number(raw) : null;
              if (n !== null && n >= min && n <= max) onChange(n);
            }}
            onBlur={() => setText(null)}
            className="h-12 w-24 rounded-field bg-transparent text-center text-[34px] font-bold tabular-nums outline-none focus:bg-chip"
          />
          {unit && <span className="pointer-events-none absolute bottom-3 left-full text-[15px] font-semibold text-muted">{unit}</span>}
        </span>
      </label>
      <button type="button" className={btn} aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => move(1)}><PlusIcon size={20} weight="bold" /></button>
    </div>
  );
}
