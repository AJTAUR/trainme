"use client";

import { useEffect, useState } from "react";
import { CloseIcon } from "@/components/icons";
import Modal from "@/components/ui/Modal";
import type { Unit } from "@/lib/units";
import type { LastSet } from "@/lib/workout/lastSets";
import { formatSetLine } from "@/lib/workout/sections";

/** Last results of an exercise: the sets of its most recent finished workout. */
export function HistorySheet({ exerciseId, name, unit, onClose }: { exerciseId: string; name: string; unit: Unit; onClose: () => void }) {
  const [sets, setSets] = useState<LastSet[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`/api/history/last-sets?exerciseId=${encodeURIComponent(exerciseId)}`)
      .then((r) => (r.ok ? (r.json() as Promise<LastSet[]>) : Promise.reject(new Error(String(r.status)))))
      .then((s) => { if (alive) setSets(s); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [exerciseId]);
  return (
    <Modal title={`${name}: last results`} variant="sheet" onClose={onClose}>
      <div className="px-5 pb-5 pt-2">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-chip"><CloseIcon size={20} /></button>
        {sets === null && !failed && <p className="text-muted">Loading…</p>}
        {failed && <p role="alert" className="text-muted">Last results need a connection.</p>}
        {sets && sets.length === 0 && <p className="text-muted">No earlier results yet. This is your first time.</p>}
        {sets && sets.length > 0 && (
          <ol className="space-y-2">
            {sets.map((s) => (
              <li key={s.setNumber} className="flex items-baseline justify-between rounded-field bg-chip px-4 py-3 text-[17px]">
                <span className="font-semibold">Set {s.setNumber}</span>
                <span>{formatSetLine({
                  ...(s.actualReps !== null && { reps: s.actualReps }),
                  ...(s.actualWeight ? { weight: s.actualWeight, unit: s.unit } : {}),
                  ...(s.durationSec !== null && s.actualReps === null && { durationSec: s.durationSec }),
                }, unit) || "done"}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </Modal>
  );
}
