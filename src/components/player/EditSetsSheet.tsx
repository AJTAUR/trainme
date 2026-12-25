"use client";

import { useState } from "react";
import { MinusIcon, PlusIcon } from "@/components/icons";
import Modal from "@/components/ui/Modal";
import { weightStep, type Unit } from "@/lib/units";
import type { SetTarget } from "@/lib/workout/sections";
import { Stepper } from "./Stepper";

/**
 * Edit one exercise's sets for THIS workout only (the saved workout is not touched): reps and weight,
 * or seconds. Sets can be added or removed only when the section does not repeat and the exercise
 * has not been started. Apply puts the changes into the running workout.
 */
export function EditSetsSheet({ name, timed, initial, unit, canChangeCount, onApply, onClose }: {
  name: string; timed: boolean; initial: SetTarget[]; unit: Unit; canChangeCount: boolean;
  onApply: (sets: SetTarget[]) => void; onClose: () => void;
}) {
  const [sets, setSets] = useState<SetTarget[]>(initial.length ? initial : [timed ? { durationSec: 30 } : { reps: 10 }]);
  const patch = (i: number, p: Partial<SetTarget>) => setSets((all) => all.map((s, n) => (n === i ? { ...s, ...p } : s)));
  const weighted = sets.some((s) => s.weight !== undefined) || initial.some((s) => s.weight !== undefined);
  return (
    <Modal title={`Edit ${name}`} variant="sheet" onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-3 pt-2">
        <p className="text-[14px] text-muted">Changes apply to this workout only. Sets you have already done keep their results.</p>
        {sets.map((s, i) => (
          <fieldset key={i} className="space-y-3 rounded-card bg-chip p-4">
            <legend className="px-1 text-[14px] font-bold uppercase tracking-wide text-muted">Set {i + 1}</legend>
            {timed ? (
              <Stepper label={`Seconds, set ${i + 1}`} value={s.durationSec ?? 30} min={5} max={3600} step={5} onChange={(n) => patch(i, { durationSec: n })} />
            ) : (
              <>
                <Stepper label={`Reps, set ${i + 1}`} value={s.reps ?? 10} min={1} max={999} onChange={(n) => patch(i, { reps: n })} />
                {(weighted || s.weight !== undefined) && (
                  <Stepper
                    label={`Weight, set ${i + 1}`} value={s.weight ?? 0} min={0} max={2000} decimals unit={(s.unit ?? unit) === "lb" ? "lbs" : "kg"}
                    stepFor={(v) => weightStep(v, s.unit ?? unit)} onChange={(n) => patch(i, { weight: n, unit: s.unit ?? unit })}
                  />
                )}
              </>
            )}
          </fieldset>
        ))}
        {canChangeCount ? (
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setSets((all) => [...all, { ...all[all.length - 1] }])} disabled={sets.length >= 20} className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-line font-semibold disabled:opacity-40"><PlusIcon size={18} weight="bold" />Add set</button>
            <button type="button" onClick={() => setSets((all) => all.slice(0, -1))} disabled={sets.length <= 1} className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-line font-semibold disabled:opacity-40"><MinusIcon size={18} weight="bold" />Remove set</button>
          </div>
        ) : (
          <p className="text-[14px] text-muted">The number of sets is fixed once the exercise has started or when its section repeats. Change it in the workout editor.</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 border-t border-line px-5 py-3">
        <button type="button" onClick={onClose} className="min-h-14 rounded-full border border-line text-[17px] font-semibold">Cancel</button>
        <button type="button" data-autofocus onClick={() => onApply(sets)} className="min-h-14 rounded-full bg-primary text-[17px] font-bold text-primary-ink">Apply</button>
      </div>
    </Modal>
  );
}
