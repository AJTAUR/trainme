"use client";

import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from "@/components/icons";
import Modal from "@/components/ui/Modal";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { Template } from "@/lib/templates";
import type { Unit } from "@/lib/units";
import { addItem, addSection, fromTemplate, toPayload, validate } from "@/lib/workout/draft";

/** Library -> "Add to a workout": pick a workout, then a section (or a new one); saves with one PUT. */
export default function AddToWorkout({ exercise, unit, onClose, onAdded }: {
  exercise: Pick<ExerciseSummary, "id" | "name"> & Partial<ExerciseSummary>;
  unit: Unit;
  onClose: () => void;
  onAdded: (message: string) => void;
}) {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState("");
  const [workout, setWorkout] = useState<Template | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/templates")
      .then((r) => (r.ok ? (r.json() as Promise<Template[]>) : Promise.reject(new Error())))
      .then((t) => { if (alive) setTemplates(t); })
      .catch(() => { if (alive) setError("Could not load your workouts."); });
    return () => { alive = false; };
  }, []);

  async function add(t: Template, sectionIndex: number | "new") {
    setBusy(true);
    setError("");
    try {
      let d = fromTemplate(t, unit);
      if (sectionIndex === "new") d = addSection(d);
      const target = d.sections[sectionIndex === "new" ? d.sections.length - 1 : sectionIndex];
      d = addItem(d, target.key, { id: exercise.id, name: exercise.name, equipment: exercise.equipment }, unit);
      const problems = Object.values(validate(d));
      if (problems.length) { setError(problems[0]); return; }
      const res = await fetch(`/api/templates/${t.id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(toPayload(d)) });
      if (!res.ok) { setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not add it."); return; }
      onAdded(`Added ${exercise.name} to ${t.name} (${target.name}).`);
    } catch { setError("Could not add it. Check your connection."); } finally { setBusy(false); }
  }

  const row = "flex min-h-[52px] w-full items-center justify-between gap-3 rounded-field px-3 text-left text-[17px] font-medium active:bg-chip disabled:opacity-50";
  return (
    <Modal title={workout ? `Add to ${workout.name}` : "Add to a workout"} variant="sheet" onClose={onClose}>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
        {workout && (
          <button type="button" onClick={() => setWorkout(null)} className="mb-1 flex min-h-11 items-center gap-1 px-2 text-[15px] font-semibold text-primary">
            <ChevronLeftIcon size={16} /> All workouts
          </button>
        )}
        {error && <p role="alert" className="px-3 py-2 text-[14px] text-danger">{error}</p>}
        {!templates && !error && <p className="px-3 py-3 text-muted">Loading…</p>}
        {templates && templates.length === 0 && <p className="px-3 py-3 text-muted">No workouts yet. Create one from the Workouts tab first.</p>}
        {!workout && templates?.map((t) => (
          <button key={t.id} type="button" className={row} onClick={() => setWorkout(t)}>
            <span className="min-w-0 truncate">{t.name}</span><ChevronRightIcon size={16} className="shrink-0 text-muted" />
          </button>
        ))}
        {workout && (
          <>
            {workout.sections.map((s, i) => (
              <button key={i} type="button" disabled={busy} className={row} onClick={() => void add(workout, i)}>
                <span className="min-w-0 truncate">{s.name}{s.repeats > 1 ? ` · ${s.repeats} x` : ""}</span>
              </button>
            ))}
            <button type="button" disabled={busy} className={`${row} text-primary`} onClick={() => void add(workout, "new")}>
              <span className="flex items-center gap-2"><PlusIcon size={18} weight="bold" /> New section</span>
            </button>
          </>
        )}
        <button type="button" onClick={onClose} className="mt-2 flex min-h-12 w-full items-center justify-center rounded-field bg-chip font-semibold">Cancel</button>
      </div>
    </Modal>
  );
}
