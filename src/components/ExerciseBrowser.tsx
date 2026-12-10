"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ExerciseCard } from "@/components/ExerciseCard";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

const PAGE = 60;
const MUSCLES = ["abdominals", "abductors", "adductors", "biceps", "calves", "chest", "forearms", "glutes", "hamstrings", "lats", "lower back", "middle back", "neck", "quadriceps", "shoulders", "traps", "triceps"];
const EQUIPMENT = ["barbell", "dumbbell", "machine", "cable", "body only", "kettlebells", "bands", "e-z curl bar", "medicine ball", "exercise ball", "foam roll", "other"];

function Chips({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {options.map((o) => {
        const on = o === value;
        return (
          <button
            key={o}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? "" : o)}
            className={`min-h-11 shrink-0 rounded-full border px-4 text-sm capitalize ${on ? "border-white bg-white text-slate-900" : "border-slate-600 text-slate-200"}`}
          >
            {o}
          </button>
        );
      })}
    </div>
  );
}

export function ExerciseBrowser({ onPick }: { onPick?: (e: ExerciseSummary) => void }) {
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [muscle, setMuscle] = useState("");
  const [equipment, setEquipment] = useState("");
  const [items, setItems] = useState<ExerciseSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const reqId = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async (offset: number) => {
    const id = ++reqId.current;
    setLoading(true);
    setError(false);
    try {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
      if (muscle) params.set("muscle", muscle);
      if (equipment) params.set("equipment", equipment);
      const res = await fetch(`/api/exercises?${params}`);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as ExerciseSummary[];
      if (id !== reqId.current) return;
      setItems((prev) => (offset === 0 ? data : [...prev, ...data]));
      setHasMore(data.length === PAGE);
    } catch {
      if (id === reqId.current) setError(true);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [debouncedQ, muscle, equipment]);

  // Fetch-on-filter-change: load() sets loading state synchronously by design.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(0); }, [load]);

  return (
    <div>
      {/* Sticks just below the status bar (the app draws under it); the ::before strip covers that area. */}
      <div className="sticky top-[env(safe-area-inset-top)] z-10 -mx-4 space-y-2 bg-slate-900/95 px-4 pb-2 pt-2 backdrop-blur before:absolute before:inset-x-0 before:bottom-full before:h-[env(safe-area-inset-top)] before:bg-slate-900">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search exercises"
          aria-label="Search exercises"
          className="min-h-11 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 text-base text-slate-100 placeholder-slate-400"
        />
        <Chips label="Muscle" options={MUSCLES} value={muscle} onChange={setMuscle} />
        <Chips label="Equipment" options={EQUIPMENT} value={equipment} onChange={setEquipment} />
      </div>
      <ul className="mt-2 space-y-2">
        {items.map((e) => <ExerciseCard key={e.id} exercise={e} onSelect={onPick} />)}
      </ul>
      {!loading && !error && items.length === 0 && <p className="mt-6 text-center text-slate-400">No exercises match.</p>}
      {error && <p role="alert" className="mt-6 text-center text-red-400">Could not load exercises.</p>}
      {(hasMore || loading) && (
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(items.length)}
          className="mt-4 min-h-11 w-full rounded-lg border border-slate-600 disabled:opacity-50"
        >
          {loading ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}
