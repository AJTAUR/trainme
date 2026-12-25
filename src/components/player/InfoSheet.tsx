"use client";

import { useEffect, useState } from "react";
import { CloseIcon } from "@/components/icons";
import Modal from "@/components/ui/Modal";
import type { ExerciseDetail } from "@/lib/exerciseDetail";
import { BodyMap } from "./BodyMap";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Info for the exercise being played: worked muscles on a body map, instructions and tips. */
export function InfoSheet({ exerciseId, name, muscles, tip, onClose }: {
  exerciseId: string; name: string; muscles: string[]; tip?: string; onClose: () => void;
}) {
  const [detail, setDetail] = useState<ExerciseDetail | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`/api/exercises/${encodeURIComponent(exerciseId)}`)
      .then((r) => (r.ok ? (r.json() as Promise<ExerciseDetail>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => { if (alive) setDetail(d); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [exerciseId]);
  const primary = detail?.primaryMuscles ?? muscles;
  const secondary = detail?.secondaryMuscles ?? [];
  return (
    <Modal title={`${name}: info`} variant="sheet" onClose={onClose} hideTitle>
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <h2 aria-hidden="true" className="text-[22px] font-bold leading-7">{name}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-chip"><CloseIcon size={20} /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-5 pt-3">
        <BodyMap primary={primary} secondary={secondary} />
        <div className="flex flex-wrap gap-2">
          {primary.map((m) => <span key={m} className="rounded-full bg-accent/15 px-3 py-1 text-[14px] font-semibold capitalize text-primary">{m}</span>)}
          {secondary.map((m) => <span key={m} className="rounded-full bg-chip px-3 py-1 text-[14px] capitalize">{m}</span>)}
          {detail?.equipment && <span className="rounded-full bg-chip px-3 py-1 text-[14px] capitalize">{detail.equipment}</span>}
        </div>
        <section aria-label="Instructions and tips">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted">Instructions &amp; Tips</h3>
          {tip && <p className="mt-2 rounded-field bg-rest p-3 text-[15px] text-warn">{tip}</p>}
          {detail && detail.instructions.length > 0 && (
            <ol className="mt-2 list-decimal space-y-2 pl-5 text-[16px] leading-snug">
              {detail.instructions.map((t, i) => <li key={i}>{capitalize(t)}</li>)}
            </ol>
          )}
          {detail && detail.instructions.length === 0 && !tip && <p className="mt-2 text-muted">No instructions for this exercise.</p>}
          {!detail && !failed && <p className="mt-2 text-muted">Loading…</p>}
          {failed && <p role="alert" className="mt-2 text-muted">Instructions need a connection. The muscles above come from your workout.</p>}
        </section>
      </div>
    </Modal>
  );
}
