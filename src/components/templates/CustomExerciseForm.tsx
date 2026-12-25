"use client";

import { useState } from "react";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import { PlusIcon } from "@/components/icons";

const EQUIPMENT = ["", "barbell", "dumbbell", "machine", "cable", "body only", "kettlebells", "bands", "other"];

/** "Create custom exercise": a name (and optional equipment) makes an exercise of your own and picks it. */
export default function CustomExerciseForm({ onCreated }: { onCreated: (e: ExerciseSummary) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [equipment, setEquipment] = useState("");
  const [muscle, setMuscle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/exercises/custom", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, ...(equipment && { equipment }), ...(muscle.trim() && { muscles: [muscle.trim()] }) }),
      });
      const body = (await res.json().catch(() => null)) as (ExerciseSummary & { error?: string }) | null;
      if (!res.ok || !body?.id) { setError(body?.error ?? "Could not create it. Try again."); return; }
      onCreated(body);
    } catch { setError("Could not create it. Check your connection."); } finally { setBusy(false); }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-field border border-dashed border-primary font-semibold text-primary">
        <PlusIcon size={18} weight="bold" /> Create custom exercise
      </button>
    );
  }
  const input = "min-h-12 w-full rounded-field border border-line bg-surface px-4 text-base";
  return (
    <form className="mt-2 space-y-2 rounded-card bg-surface p-3 shadow-soft" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
      <input aria-label="Exercise name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Exercise name" maxLength={100} className={input} />
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Equipment" value={equipment} onChange={(e) => setEquipment(e.target.value)} className={input}>
          {EQUIPMENT.map((e) => <option key={e} value={e}>{e || "Equipment"}</option>)}
        </select>
        <input aria-label="Main muscle" value={muscle} onChange={(e) => setMuscle(e.target.value)} placeholder="Main muscle" maxLength={40} className={input} />
      </div>
      {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 rounded-field bg-chip font-semibold">Cancel</button>
        <button type="submit" disabled={busy || !name.trim()} className="min-h-11 rounded-field bg-primary font-semibold text-primary-ink disabled:opacity-50">{busy ? "Creating…" : "Create"}</button>
      </div>
    </form>
  );
}
