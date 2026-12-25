"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ExerciseMedia } from "@/components/ExerciseMedia";
import { CloseIcon } from "@/components/icons";
import Modal from "@/components/ui/Modal";
import type { ExerciseDetail } from "@/lib/exerciseDetail";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { Unit } from "@/lib/units";
import { formatSetLine } from "@/lib/workout/sections";
import type { LastSet } from "@/lib/workout/lastSets";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Bottom sheet with everything about one exercise: visual, muscles, equipment, instructions, last time. */
export default function ExerciseDetailSheet({ exercise, unit, onClose, footer }: {
  exercise: Pick<ExerciseSummary, "id" | "name"> & Partial<ExerciseSummary>;
  unit?: Unit;
  onClose: () => void;
  /** e.g. the library's "Add to a workout" button. */
  footer?: ReactNode;
}) {
  const [detail, setDetail] = useState<ExerciseDetail | null>(null);
  const [last, setLast] = useState<LastSet[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/exercises/${encodeURIComponent(exercise.id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<ExerciseDetail>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (alive) setDetail(d); })
      .catch(() => { if (alive) setFailed(true); });
    fetch(`/api/history/last-sets?exerciseId=${encodeURIComponent(exercise.id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<LastSet[]>) : []))
      .then((s) => { if (alive) setLast(s); })
      .catch(() => { if (alive) setLast([]); });
    return () => { alive = false; };
  }, [exercise.id]);

  const shown = detail ?? { primaryMuscles: [], imageUrls: [], mediaUrl: null, equipment: null, ...exercise, secondaryMuscles: [], instructions: [] };
  return (
    <Modal title={exercise.name} variant="sheet" onClose={onClose} hideTitle>
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <h2 aria-hidden="true" className="text-[22px] font-bold leading-7">{exercise.name}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-chip">
          <CloseIcon size={20} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-3" data-testid="exercise-sheet-body">
        <ExerciseMedia exercise={{ name: shown.name ?? exercise.name, primaryMuscles: shown.primaryMuscles, imageUrls: shown.imageUrls, mediaUrl: shown.mediaUrl }} className="aspect-[4/3] w-full" eager />
        <div className="flex flex-wrap gap-2">
          {shown.primaryMuscles.map((m) => <span key={m} className="rounded-full bg-primary/10 px-3 py-1 text-[14px] font-semibold capitalize text-primary">{m}</span>)}
          {shown.secondaryMuscles.map((m) => <span key={m} className="rounded-full bg-chip px-3 py-1 text-[14px] capitalize">{m}</span>)}
          {shown.equipment && <span className="rounded-full bg-chip px-3 py-1 text-[14px] capitalize">{shown.equipment}</span>}
        </div>
        {last && last.length > 0 && (
          <section aria-label="Last time">
            <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Last time</h3>
            <ul className="mt-1.5 space-y-1 text-[16px]">
              {last.map((s) => (
                <li key={s.setNumber}>
                  Set {s.setNumber}: {formatSetLine({
                    ...(s.actualReps !== null && { reps: s.actualReps }),
                    ...(s.actualWeight ? { weight: s.actualWeight, unit: s.unit } : {}),
                    ...(s.durationSec !== null && s.actualReps === null && { durationSec: s.durationSec }),
                  }, unit) || "done"}
                </li>
              ))}
            </ul>
          </section>
        )}
        {shown.instructions.length > 0 && (
          <section aria-label="Instructions">
            <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Instructions</h3>
            <ol className="mt-1.5 list-decimal space-y-2 pl-5 text-[16px] leading-snug">
              {shown.instructions.map((t, i) => <li key={i}>{capitalize(t)}</li>)}
            </ol>
          </section>
        )}
        {!detail && !failed && <p className="text-muted">Loading…</p>}
        {failed && !detail && <p role="alert" className="text-danger">Could not load the instructions.</p>}
        {detail && detail.instructions.length === 0 && <p className="text-muted">No instructions for this exercise.</p>}
      </div>
      {footer && <div className="border-t border-line px-5 py-3">{footer}</div>}
    </Modal>
  );
}
