"use client";

import { useState } from "react";
import Modal from "@/components/ui/Modal";
import { weightStep, type Unit } from "@/lib/units";
import { Stepper } from "./Stepper";

/**
 * "Complete Set" for a reps set: reps and weight, prefilled from the target (or last time),
 * whole numbers by the buttons, a decimal only by typing. Done logs what is shown.
 */
export function CompleteSetSheet({ title, initialReps, initialWeight, unit, showWeight, onDone, onClose }: {
  title: string; initialReps: number; initialWeight: number; unit: Unit; showWeight: boolean;
  onDone: (reps: number, weight: number | null) => void; onClose: () => void;
}) {
  const [reps, setReps] = useState(initialReps);
  const [weight, setWeight] = useState(initialWeight);
  return (
    <Modal title="Complete set" variant="sheet" onClose={onClose}>
      <div className="space-y-5 px-5 pb-5 pt-3">
        <p className="text-[15px] text-muted">{title}</p>
        <Stepper label="Reps" value={reps} onChange={setReps} min={0} max={999} />
        {showWeight && (
          <Stepper label="Weight" value={weight} onChange={setWeight} unit={unit === "lb" ? "lbs" : "kg"} min={0} max={2000} decimals
            stepFor={(v) => weightStep(v, unit)} />
        )}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={onClose} className="min-h-14 rounded-full border border-line text-[17px] font-semibold">Cancel</button>
          <button type="button" data-autofocus onClick={() => onDone(reps, showWeight ? weight : null)} className="min-h-14 rounded-full bg-primary text-[17px] font-bold text-primary-ink">Log set</button>
        </div>
      </div>
    </Modal>
  );
}
