"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { Template, TemplateItem } from "@/lib/templates";
import type { Unit } from "@/lib/units";
import { useSettings } from "@/hooks/useSettings";
import { itemWithType } from "@/lib/templateItemDefaults";
import ScreenFrame from "@/components/shell/ScreenFrame";
import { ExercisePicker } from "./ExercisePicker";
import { TemplateItemRow } from "./TemplateItemRow";

type Draft = { key: string; item: TemplateItem };
let counter = 0;
const nextKey = () => `k${++counter}`;

export function TemplateBuilder({ id }: { id: string | "new" }) {
  const router = useRouter();
  const isNew = id === "new";
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [exercises, setExercises] = useState<Record<string, ExerciseSummary>>({});
  const [unit, setUnit] = useState<Unit>("lb");
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (isNew) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/templates");
        if (!res.ok) throw new Error();
        const t = ((await res.json()) as Template[]).find((x) => x.id === id);
        if (!t) throw new Error("missing");
        const ids = [...new Set(t.items.map((i) => i.exerciseId))];
        const ex = ids.length ? ((await (await fetch(`/api/exercises?ids=${ids.join(",")}`)).json()) as ExerciseSummary[]) : [];
        if (cancelled) return;
        setName(t.name);
        setDrafts(t.items.map((item) => ({ key: nextKey(), item })));
        setExercises(Object.fromEntries(ex.map((e) => [e.id, e])));
        if (t.items[0]) setUnit(t.items[0].unit);
      } catch {
        if (!cancelled) setError("Could not load this workout.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, isNew]);

  // New items follow the owner's unit setting (falls back to the template's own unit until loaded).
  const { settings } = useSettings();
  const newItemUnit: Unit = settings?.units ?? unit;

  const update = (key: string, item: TemplateItem) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, item } : x)));
  const move = (i: number, dir: -1 | 1) =>
    setDrafts((d) => {
      const copy = [...d];
      [copy[i], copy[i + dir]] = [copy[i + dir], copy[i]];
      return copy;
    });

  function add(e: ExerciseSummary) {
    setExercises((m) => ({ ...m, [e.id]: e }));
    setDrafts((d) => [...d, { key: nextKey(), item: itemWithType(e.id, "weighted_reps", newItemUnit) }]);
    setPicking(false);
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(isNew ? "/api/templates" : `/api/templates/${id}`, {
        method: isNew ? "POST" : "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, items: drafts.map((d) => d.item) }),
      });
      if (!res.ok) {
        setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not save.");
        return;
      }
      router.push("/templates");
    } catch {
      setError("Could not save. Check your connection and retry.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this workout?")) return;
    const res = await fetch(`/api/templates/${id}`, { method: "DELETE" });
    if (res.ok || res.status === 404) router.push("/templates");
    else setError("Could not delete.");
  }

  if (loading) {
    return <ScreenFrame title={isNew ? "New workout" : "Edit workout"} closeHref="/templates"><p className="px-4 py-6 text-muted">Loading…</p></ScreenFrame>;
  }

  return (
    <ScreenFrame
      title={isNew ? "New workout" : "Edit workout"}
      closeHref="/templates"
      bottom={
        <button
          type="button"
          disabled={saving || !name.trim()}
          onClick={() => void save()}
          className="min-h-12 w-full rounded-field bg-primary font-semibold text-primary-ink disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      }
    >
      <div className="space-y-3 px-4 py-3">
        <input
          aria-label="Workout name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Workout name"
          maxLength={100}
          className="min-h-12 w-full rounded-field border border-line bg-surface px-4 text-lg font-semibold"
        />
        <ul className="space-y-3">
          {drafts.map((d, i) => (
            <TemplateItemRow
              key={d.key}
              item={d.item}
              exercise={exercises[d.item.exerciseId]}
              first={i === 0}
              last={i === drafts.length - 1}
              onChange={(item) => update(d.key, item)}
              onMove={(dir) => move(i, dir)}
              onRemove={() => setDrafts((x) => x.filter((y) => y.key !== d.key))}
            />
          ))}
        </ul>
        {drafts.length === 0 && <p className="py-4 text-center text-muted">No exercises yet.</p>}
        <button type="button" onClick={() => setPicking(true)} className="min-h-12 w-full rounded-field border border-line bg-surface font-semibold">
          Add exercise
        </button>
        {!isNew && (
          <button type="button" onClick={() => void remove()} className="min-h-12 w-full rounded-field border border-danger font-semibold text-danger">
            Delete
          </button>
        )}
        {error && <p role="alert" className="text-danger">{error}</p>}
      </div>
      {picking && <ExercisePicker onPick={add} onClose={() => setPicking(false)} />}
    </ScreenFrame>
  );
}
