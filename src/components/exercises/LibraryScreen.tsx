"use client";

import { useState } from "react";
import { ExerciseBrowser } from "@/components/ExerciseBrowser";
import PageHeader from "@/components/shell/PageHeader";
import { useSettings } from "@/hooks/useSettings";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import AddToWorkout from "./AddToWorkout";
import ExerciseDetailSheet from "./ExerciseDetailSheet";

export default function LibraryScreen() {
  const { settings } = useSettings();
  const unit = settings?.units ?? "lb";
  const [open, setOpen] = useState<ExerciseSummary | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <>
      <PageHeader title="Library" subtitle="Search and browse every exercise." />
      {message && <p role="status" className="mx-4 mb-2 rounded-field bg-rest px-4 py-2 text-[14px] text-warn">{message}</p>}
      <ExerciseBrowser onPick={(e) => { setMessage(null); setOpen(e); }} />
      {open && (
        <ExerciseDetailSheet
          exercise={open} unit={unit} onClose={() => { setOpen(null); setAdding(false); }}
          footer={
            <button type="button" onClick={() => setAdding(true)} className="min-h-12 w-full rounded-field bg-primary font-semibold text-primary-ink">
              Add to a workout
            </button>
          }
        />
      )}
      {open && adding && (
        <AddToWorkout
          exercise={open} unit={unit} onClose={() => setAdding(false)}
          onAdded={(m) => { setAdding(false); setOpen(null); setMessage(m); }}
        />
      )}
    </>
  );
}
