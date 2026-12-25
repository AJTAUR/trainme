"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, MinusIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { errorOf, readApiError } from "@/lib/api/errors";
import ScreenFrame from "@/components/shell/ScreenFrame";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useExerciseSummaries } from "@/hooks/useExerciseSummaries";
import { useSettings } from "@/hooks/useSettings";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import type { Template } from "@/lib/templates";
import {
  addItem, addSection, addSet, duplicateSet, emptyDraft, fromTemplate, moveItem, moveSection, removeItem, removeSection, removeSet,
  renameSection, setNote, setRepeats, setTracking, signature, swapExercise, toPayload, updateSet, validate, type Draft,
} from "@/lib/workout/draft";
import { deleteWorkout, planNotice } from "@/lib/workout/clientApi";
import { setFlash } from "@/lib/workout/scheduleOn";
import { MAX_REPEATS } from "@/lib/workout/sections";
import type { TemplateKind } from "@/db/schema";
import CustomExerciseForm from "./CustomExerciseForm";
import { ExercisePicker } from "./ExercisePicker";
import ItemEditor from "./ItemEditor";

const KINDS: { value: TemplateKind; label: string }[] = [
  { value: "main", label: "Main" }, { value: "extra", label: "Extra" }, { value: "backup", label: "Backup" },
];
const field = "min-h-12 w-full rounded-field border border-line bg-surface px-4 text-base";
const iconBtn = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-chip disabled:opacity-30";

type Picker = { type: "add"; sectionKey: string } | { type: "swap"; itemKey: string } | null;

export function TemplateBuilder({ id }: { id: string | "new" }) {
  const router = useRouter();
  const isNew = id === "new";
  const { settings } = useSettings();
  const unit = settings?.units ?? "lb";
  const [draft, setDraft] = useState<Draft>(() => emptyDraft());
  const [saved, setSaved] = useState(() => signature(emptyDraft()));
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(isNew ? "ready" : "loading");
  const [picked, setPicked] = useState<Record<string, ExerciseSummary>>({});
  const [picker, setPicker] = useState<Picker>(null);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const [loadError, setLoadError] = useState("Could not load this workout.");
  const [askDiscard, setAskDiscard] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [defaultMinutes, setDefaultMinutes] = useState<number | null>(null);

  useEffect(() => {
    if (isNew) return;
    let alive = true;
    fetch(`/api/templates/${id}`)
      .then(async (r) => (r.ok ? (r.json() as Promise<Template>) : Promise.reject(new Error(await readApiError(r, "Could not load this workout.")))))
      .then((t) => {
        if (!alive) return;
        const d = fromTemplate(t, "lb");
        setDraft(d);
        setSaved(signature(d));
        setDefaultMinutes(t.estimatedMinutes);
        setLoadState("ready");
      })
      .catch((e: unknown) => { if (alive) { setLoadError(errorOf(e, "Could not load this workout.")); setLoadState("error"); } });
    return () => { alive = false; };
  }, [id, isNew]);

  const loaded = useExerciseSummaries(draft.sections.flatMap((s) => s.items.map((i) => i.exerciseId)));
  const exercises = useMemo(() => ({ ...loaded, ...picked }), [loaded, picked]);
  const errors = useMemo(() => validate(draft), [draft]);
  const dirty = signature(draft) !== saved;
  const show = submitted ? errors : {};
  const edit = (f: (d: Draft) => Draft) => setDraft((d) => f(d));

  const leave = () => {
    if (typeof window !== "undefined" && window.history.length > 1) router.back();
    else router.push("/workouts");
  };
  const close = () => (dirty ? setAskDiscard(true) : leave());

  async function apply() {
    setSubmitted(true);
    setServerError("");
    if (Object.keys(errors).length) return;
    setSaving(true);
    try {
      const res = await fetch(isNew ? "/api/templates" : `/api/templates/${id}`, {
        method: isNew ? "POST" : "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(toPayload(draft)),
      });
      if (!res.ok) {
        setServerError(await readApiError(res, "Could not save."));
        return;
      }
      setSaved(signature(draft));
      setFlash(isNew ? `Created “${draft.name.trim()}”.` : `Applied your changes to “${draft.name.trim()}”.`);
      if (window.history.length > 1) router.back(); else router.push("/workouts");
    } catch {
      setServerError("Could not save. Check your connection and retry.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setDeleting(true);
    try {
      const { removedFromPlan } = await deleteWorkout(id);
      setFlash(planNotice(removedFromPlan) ?? `Deleted “${draft.name.trim()}”.`);
      router.replace("/workouts");
    } catch (e) {
      setServerError(errorOf(e, "Could not delete."));
      setAskDelete(false);
    } finally { setDeleting(false); }
  }

  const title = isNew ? "New workout" : "Edit workout";
  if (loadState !== "ready") {
    return (
      <ScreenFrame title={title} onClose={leave}>
        {loadState === "loading"
          ? <div className="space-y-3 px-4 py-4" aria-busy="true" aria-label="Loading"><div className="h-14 animate-pulse rounded-field bg-surface" /><div className="h-40 animate-pulse rounded-card bg-surface" /></div>
          : <p role="alert" className="px-4 py-6 text-danger">{loadError}</p>}
      </ScreenFrame>
    );
  }

  const pickExercise = (e: ExerciseSummary) => {
    setPicked((m) => ({ ...m, [e.id]: e }));
    if (picker?.type === "add") edit((d) => addItem(d, picker.sectionKey, e, unit));
    else if (picker?.type === "swap") edit((d) => swapExercise(d, picker.itemKey, e));
    setPicker(null);
  };

  return (
    <ScreenFrame
      title={title}
      onClose={close}
      bottom={
        <div>
          {serverError && <p role="alert" className="mb-2 text-center text-[14px] text-danger">{serverError}</p>}
          {submitted && Object.keys(errors).length > 0 && <p role="alert" className="mb-2 text-center text-[14px] text-danger">Fix the highlighted items first.</p>}
          <button type="button" disabled={saving} onClick={() => void apply()} className="min-h-12 w-full rounded-field bg-primary font-semibold text-primary-ink disabled:opacity-60">
            {saving ? "Saving…" : isNew ? "Create" : "Apply"}
          </button>
        </div>
      }
    >
      <div className="space-y-4 px-4 py-3">
        <div>
          <input aria-label="Workout name" aria-invalid={!!show.name} value={draft.name} onChange={(e) => edit((d) => ({ ...d, name: e.target.value }))} placeholder="Workout name" maxLength={100} className={`${field} text-lg font-semibold`} />
          {show.name && <p role="alert" className="px-1 pt-1 text-[13px] text-danger">{show.name}</p>}
        </div>

        <div role="group" aria-label="Type" className="grid grid-cols-3 gap-1 rounded-field bg-chip p-1">
          {KINDS.map((k) => (
            <button
              key={k.value} type="button" aria-pressed={draft.kind === k.value} onClick={() => edit((d) => ({ ...d, kind: k.value }))}
              className={`min-h-11 rounded-[10px] text-[15px] font-semibold ${draft.kind === k.value ? "bg-surface shadow-soft" : "text-muted"}`}
            >
              {k.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-[1fr_auto] items-center gap-3">
          <label className="text-[15px] text-muted" htmlFor="minutes">Minutes {defaultMinutes ? `(auto: about ${defaultMinutes})` : "(optional, otherwise estimated)"}</label>
          <input id="minutes" inputMode="numeric" aria-invalid={!!show.minutes} value={draft.minutes} onChange={(e) => edit((d) => ({ ...d, minutes: e.target.value }))} placeholder="Auto" className="h-12 w-24 rounded-field border border-line bg-surface px-3 text-center text-base" />
        </div>
        {show.minutes && <p role="alert" className="-mt-2 px-1 text-[13px] text-danger">{show.minutes}</p>}

        <textarea aria-label="Notes" value={draft.notes} onChange={(e) => edit((d) => ({ ...d, notes: e.target.value }))} placeholder="Notes (optional)" rows={2} maxLength={2000} className={`${field} py-3`} />

        {show.workout && <p role="alert" className="text-[14px] text-danger">{show.workout}</p>}

        <div className="space-y-4">
          {draft.sections.map((s, si) => (
            <section key={s.key} aria-label={`Section ${si + 1}`} className="overflow-hidden rounded-card bg-surface shadow-soft">
              <div className="space-y-2 bg-chip p-2.5">
                <div className="flex items-center gap-1">
                  <input aria-label={`Section ${si + 1} name`} aria-invalid={!!show[`section:${s.key}`]} value={s.name} onChange={(e) => edit((d) => renameSection(d, s.key, e.target.value))} maxLength={60} className="h-11 min-w-0 flex-1 rounded-field border border-line bg-surface px-3 text-base font-semibold" />
                  <button type="button" aria-label={`Move section ${si + 1} up`} disabled={si === 0} className={iconBtn} onClick={() => edit((d) => moveSection(d, s.key, -1))}><ArrowUpIcon size={20} /></button>
                  <button type="button" aria-label={`Move section ${si + 1} down`} disabled={si === draft.sections.length - 1} className={iconBtn} onClick={() => edit((d) => moveSection(d, s.key, 1))}><ArrowDownIcon size={20} /></button>
                  <button type="button" aria-label={`Delete section ${si + 1}`} className={`${iconBtn} text-danger`} onClick={() => edit((d) => removeSection(d, s.key))}><TrashIcon size={20} /></button>
                </div>
                <div className="flex items-center justify-between px-1">
                  <span className="text-[14px] font-semibold text-muted">Repeats {s.repeats} x</span>
                  <div className="flex items-center gap-1" role="group" aria-label={`Repeats for ${s.name || `section ${si + 1}`}`}>
                    <button type="button" aria-label="Fewer repeats" disabled={s.repeats <= 1} className="flex h-11 w-11 items-center justify-center rounded-full bg-surface disabled:opacity-40" onClick={() => edit((d) => setRepeats(d, s.key, s.repeats - 1))}><MinusIcon size={18} weight="bold" /></button>
                    <span aria-live="polite" className="w-8 text-center text-[17px] font-bold tabular-nums">{s.repeats}</span>
                    <button type="button" aria-label="More repeats" disabled={s.repeats >= MAX_REPEATS} className="flex h-11 w-11 items-center justify-center rounded-full bg-surface disabled:opacity-40" onClick={() => edit((d) => setRepeats(d, s.key, s.repeats + 1))}><PlusIcon size={18} weight="bold" /></button>
                  </div>
                </div>
                {show[`section:${s.key}`] && <p role="alert" className="px-1 text-[13px] text-danger">{show[`section:${s.key}`]}</p>}
              </div>
              <ul className="divide-y divide-line">
                {s.items.map((it, ii) => (
                  <ItemEditor
                    key={it.key} item={it} summary={exercises[it.exerciseId]} first={ii === 0} last={ii === s.items.length - 1} errors={show}
                    actions={{
                      onMove: (dir) => edit((d) => moveItem(d, it.key, dir)),
                      onRemove: () => edit((d) => removeItem(d, it.key)),
                      onSwap: () => setPicker({ type: "swap", itemKey: it.key }),
                      onTracking: (t) => edit((d) => setTracking(d, it.key, t)),
                      onNote: (n) => edit((d) => setNote(d, it.key, n)),
                      onAddSet: () => edit((d) => addSet(d, it.key)),
                      onDuplicateSet: (k) => edit((d) => duplicateSet(d, it.key, k)),
                      onRemoveSet: (k) => edit((d) => removeSet(d, it.key, k)),
                      onSet: (k, patch) => edit((d) => updateSet(d, it.key, k, patch)),
                    }}
                  />
                ))}
              </ul>
              <div className="p-2.5">
                <button type="button" onClick={() => setPicker({ type: "add", sectionKey: s.key })} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-field border border-line font-semibold">
                  <PlusIcon size={18} weight="bold" /> Add exercise
                </button>
              </div>
            </section>
          ))}
        </div>

        <button type="button" onClick={() => edit(addSection)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-field bg-surface font-semibold text-primary shadow-soft">
          <PlusIcon size={18} weight="bold" /> Add section
        </button>

        {!isNew && (
          <button type="button" onClick={() => setAskDelete(true)} className="min-h-12 w-full rounded-field border border-danger font-semibold text-danger">
            Delete workout
          </button>
        )}
      </div>

      {picker && (
        <ExercisePicker
          title={picker.type === "swap" ? "Swap exercise" : "Add exercise"}
          onPick={pickExercise} onClose={() => setPicker(null)}
          header={<CustomExerciseForm onCreated={pickExercise} />}
        />
      )}
      {askDiscard && (
        <ConfirmDialog title="Discard changes?" confirmLabel="Discard" cancelLabel="Keep editing" danger onConfirm={() => { setAskDiscard(false); leave(); }} onCancel={() => setAskDiscard(false)}>
          <p>Your edits to this workout have not been applied.</p>
        </ConfirmDialog>
      )}
      {askDelete && (
        <ConfirmDialog title="Delete this workout?" confirmLabel="Delete" danger busy={deleting} onConfirm={() => void remove()} onCancel={() => setAskDelete(false)}>
          <p><strong className="font-semibold text-ink">{draft.name || "This workout"}</strong> will be removed. Past sessions keep their history.</p>
        </ConfirmDialog>
      )}
    </ScreenFrame>
  );
}
