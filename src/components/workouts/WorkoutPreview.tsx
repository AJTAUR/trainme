"use client";

import { errorOf, readApiError } from "@/lib/api/errors";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ExerciseMedia } from "@/components/ExerciseMedia";
import ExerciseDetailSheet from "@/components/exercises/ExerciseDetailSheet";
import {
  ChevronRightIcon, CopyIcon, EditIcon, NoteIcon, RepeatIcon, RetryIcon, SchedulePlanIcon, TrashIcon,
} from "@/components/icons";
import ScreenFrame from "@/components/shell/ScreenFrame";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import MenuButton from "@/components/ui/MenuButton";
import Modal from "@/components/ui/Modal";
import { useExerciseSummaries } from "@/hooks/useExerciseSummaries";
import { useSettings } from "@/hooks/useSettings";
import type { Template } from "@/lib/templates";
import { deleteWorkout, duplicateWorkout, planNotice } from "@/lib/workout/clientApi";
import { WEEKDAY_LONG, WEEKDAY_NAMES, daysOf, scheduleBody, setFlash, type PlanNow } from "@/lib/workout/scheduleOn";
import { formatSetLine, type SectionItem } from "@/lib/workout/sections";
import { versionOn } from "@/lib/schedule";
import { EquipmentIcon, equipmentText } from "./Equipment";

type State = { status: "loading" } | { status: "error"; notFound: boolean; message?: string } | { status: "ready"; template: Template };

function SchedulePicker({ templateId, onClose, onSaved }: { templateId: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [plan, setPlan] = useState<PlanNow | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/schedule")
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(await readApiError(r, "Could not load your plan.")))))
      .then((s: { versions: { effectiveFrom: string; weekdays: number[]; assignments?: Record<string, string> }[]; today: string; assignments: Record<string, string> }) => {
        if (!alive) return;
        const weekdays = versionOn(s.today, s.versions)?.weekdays ?? [];
        const p = { weekdays, assignments: s.assignments };
        setPlan(p);
        setChosen(daysOf(p, templateId));
      })
      .catch((e: unknown) => { if (alive) setError(errorOf(e, "Could not load your plan.")); });
    return () => { alive = false; };
  }, [templateId]);

  const toggle = (d: number) => setChosen((c) => (c.includes(d) ? c.filter((x) => x !== d) : [...c, d]));
  async function save() {
    if (!plan) return;
    const body = scheduleBody(plan, templateId, chosen);
    if (!body.weekdays.length) { setError("Keep at least one workout day in your week."); return; }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/schedule", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) { setError(await readApiError(res, "Could not save.")); return; }
      onSaved(chosen.length ? `Scheduled on ${chosen.map((d) => WEEKDAY_NAMES[d]).join(", ")}.` : "Taken out of your weekly plan.");
    } catch { setError("Could not save. Check your connection and retry."); } finally { setSaving(false); }
  }

  return (
    <Modal title="Schedule on…" variant="sheet" onClose={onClose}>
      <div className="px-5 pb-5 pt-3">
        <p className="text-[15px] text-muted">Pick the days of the week this workout repeats. Other days keep their workouts.</p>
        <div role="group" aria-label="Weekdays" className="mt-4 grid grid-cols-7 gap-1.5">
          {WEEKDAY_NAMES.map((n, d) => (
            <button
              key={n} type="button" aria-pressed={chosen.includes(d)} aria-label={WEEKDAY_LONG[d]} disabled={!plan}
              onClick={() => toggle(d)}
              className={`min-h-12 rounded-field text-[14px] font-semibold ${chosen.includes(d) ? "bg-primary text-primary-ink" : "bg-chip text-ink"} disabled:opacity-50`}
            >
              {n}
            </button>
          ))}
        </div>
        {error && <p role="alert" className="mt-3 text-[14px] text-danger">{error}</p>}
        <button type="button" disabled={!plan || saving} onClick={() => void save()} className="mt-5 min-h-12 w-full rounded-field bg-primary font-semibold text-primary-ink disabled:opacity-50">
          {saving ? "Saving…" : "Save plan"}
        </button>
      </div>
    </Modal>
  );
}

function ExerciseRow({ item, unit, summary, onOpen }: {
  item: SectionItem; unit: "lb" | "kg"; summary?: Parameters<typeof ExerciseMedia>[0]["exercise"] & { id?: string }; onOpen: () => void;
}) {
  const name = item.name ?? item.exerciseId;
  return (
    <li>
      <button type="button" onClick={onOpen} aria-label={`${name}, details`} className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left active:bg-chip">
        <ExerciseMedia exercise={summary ?? { name, primaryMuscles: [], imageUrls: [], mediaUrl: null }} className="h-14 w-14 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[17px] font-bold leading-6">{name}</span>
          {item.sets.map((s, i) => (
            <span key={i} className="block text-[15px] leading-5 text-muted">{formatSetLine(s, unit) || "Set"}</span>
          ))}
          {item.note && (
            <span className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full bg-chip px-2.5 py-1 text-[13px] text-ink">
              <NoteIcon size={14} className="shrink-0" /><span className="truncate">{item.note}</span>
            </span>
          )}
        </span>
        <ChevronRightIcon size={18} className="shrink-0 text-muted" />
      </button>
    </li>
  );
}

export default function WorkoutPreview({ id }: { id: string }) {
  const router = useRouter();
  const { settings } = useSettings();
  const unit = settings?.units ?? "lb";
  const [state, setState] = useState<State>({ status: "loading" });
  const [sheetFor, setSheetFor] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(() => {
    setState({ status: "loading" });
    fetch(`/api/templates/${id}`)
      .then(async (r) => {
        if (r.status === 404 || r.status === 400) return setState({ status: "error", notFound: true });
        if (!r.ok) throw new Error(await readApiError(r, "Could not load this workout."));
        setState({ status: "ready", template: (await r.json()) as Template });
      })
      .catch((e: unknown) => setState({ status: "error", notFound: false, message: errorOf(e, "Could not load this workout.") }));
  }, [id]);
  useEffect(() => { load(); }, [load]); // eslint-disable-line react-hooks/set-state-in-effect

  const template = state.status === "ready" ? state.template : null;
  const exercises = useExerciseSummaries(template?.items.map((i) => i.exerciseId) ?? []);

  async function remove() {
    setDeleting(true);
    try {
      const { removedFromPlan } = await deleteWorkout(id);
      setFlash(planNotice(removedFromPlan) ?? `Deleted “${template?.name}”.`);
      router.replace("/workouts");
    } catch (e) {
      setProblem(errorOf(e, "Could not delete."));
      setConfirmDelete(false);
    } finally { setDeleting(false); }
  }

  const menu = template && (
    <MenuButton
      label="More actions" title={template.name}
      items={[
        { label: "Edit", icon: <EditIcon size={22} />, onSelect: () => router.push(`/templates/${id}`) },
        { label: "Duplicate", icon: <CopyIcon size={22} />, onSelect: () => void duplicateWorkout(id).then((t) => router.push(`/workouts/${t.id}`), (e: unknown) => setProblem(errorOf(e, "Could not copy."))) },
        { label: "Schedule on…", icon: <SchedulePlanIcon size={22} />, onSelect: () => setScheduling(true) },
        { label: "Delete", icon: <TrashIcon size={22} />, danger: true, onSelect: () => setConfirmDelete(true) },
      ]}
    />
  );

  const minutes = template ? (template.durationMins ?? template.estimatedMinutes) : 0;
  return (
    <ScreenFrame
      title={template?.name ?? "Workout"}
      closeHref="/workouts" closeIcon="back"
      action={menu}
      bottom={template && (
        <Link
          href={`/play?start=${id}`}
          aria-disabled={template.items.length === 0}
          className={`flex min-h-12 w-full items-center justify-center rounded-field bg-primary font-semibold text-primary-ink ${template.items.length === 0 ? "pointer-events-none opacity-50" : ""}`}
        >
          Start Workout
        </Link>
      )}
    >
      {state.status === "loading" && (
        <div className="space-y-3 px-4 py-4" aria-busy="true" aria-label="Loading">
          <div className="h-24 animate-pulse rounded-card bg-surface" /><div className="h-48 animate-pulse rounded-card bg-surface" />
        </div>
      )}
      {state.status === "error" && (
        <div role="alert" className="m-4 rounded-card bg-surface p-6 text-center shadow-soft">
          <p className="font-semibold text-danger">{state.notFound ? "This workout no longer exists." : state.message ?? "Could not load this workout."}</p>
          {state.notFound
            ? <Link href="/workouts" className="mt-3 inline-flex min-h-11 items-center rounded-full bg-chip px-5 font-semibold">Back to workouts</Link>
            : <button type="button" onClick={load} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-chip px-5 font-semibold"><RetryIcon size={18} /> Try again</button>}
        </div>
      )}
      {template && (
        <div className="space-y-5 px-4 pb-6 pt-1">
          <p className="px-1 text-[15px] text-muted">
            {template.durationMins === null ? "~" : ""}{minutes} mins · {template.items.length} {template.items.length === 1 ? "exercise" : "exercises"}
            {template.kind !== "main" ? ` · ${template.kind === "extra" ? "Extra" : "Backup"}` : ""}
          </p>
          {message && <p role="status" className="rounded-field bg-rest px-4 py-2 text-[14px] text-warn">{message}</p>}
          {problem && <p role="alert" className="rounded-field bg-danger-bg px-4 py-2 text-[14px] text-danger">{problem}</p>}
          {template.notes && <p className="rounded-card bg-surface p-4 text-[15px] shadow-soft">{template.notes}</p>}

          {template.equipment.length > 0 && (
            <section aria-label="Equipment">
              <h2 className="px-1 text-[20px] font-bold">Equipment</h2>
              <ul className="mt-2 divide-y divide-line rounded-card bg-surface shadow-soft">
                {template.equipment.map((e) => (
                  <li key={e.id} className="flex min-h-[52px] items-center gap-3 px-4 text-[16px]">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary"><EquipmentIcon id={e.id} size={22} /></span>
                    {equipmentText(e)}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label="Workout preview">
            <h2 className="px-1 text-[20px] font-bold">Workout preview</h2>
            {template.sections.length === 0 && <p className="mt-2 rounded-card bg-surface p-5 text-center text-muted shadow-soft">No exercises yet. Edit this workout to add some.</p>}
            <div className="mt-2 space-y-4">
              {template.sections.map((s, si) => (
                <div key={si} role="group" aria-label={s.name} className="overflow-hidden rounded-card bg-surface shadow-soft">
                  <div className="flex min-h-11 items-center justify-between gap-3 bg-chip px-4">
                    <h3 className="truncate text-[14px] font-semibold uppercase tracking-wide text-muted">{s.name}</h3>
                    {s.repeats > 1 && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-3 py-1 text-[13px] font-semibold text-primary">
                        <RepeatIcon size={14} weight="bold" />Repeats {s.repeats} x
                      </span>
                    )}
                  </div>
                  <ul className="divide-y divide-line">
                    {s.items.map((it, ii) => (
                      <ExerciseRow
                        key={ii} item={it} unit={unit} summary={exercises[it.exerciseId]}
                        onOpen={() => setSheetFor({ id: it.exerciseId, name: it.name ?? it.exerciseId })}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {sheetFor && <ExerciseDetailSheet exercise={{ ...exercises[sheetFor.id], ...sheetFor }} unit={unit} onClose={() => setSheetFor(null)} />}
      {scheduling && <SchedulePicker templateId={id} onClose={() => setScheduling(false)} onSaved={(m) => { setScheduling(false); setMessage(m); }} />}
      {confirmDelete && template && (
        <ConfirmDialog title="Delete this workout?" confirmLabel="Delete" danger busy={deleting} onConfirm={() => void remove()} onCancel={() => setConfirmDelete(false)}>
          <p><strong className="font-semibold text-ink">{template.name}</strong> will be removed. Past sessions keep their history.</p>
        </ConfirmDialog>
      )}
    </ScreenFrame>
  );
}
