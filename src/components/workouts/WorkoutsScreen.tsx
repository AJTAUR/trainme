"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CopyIcon, EditIcon, LibraryIcon, PlusIcon, RetryIcon, TrashIcon } from "@/components/icons";
import PageHeader from "@/components/shell/PageHeader";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import MenuButton from "@/components/ui/MenuButton";
import SwipeRow from "@/components/ui/SwipeRow";
import { localDate } from "@/lib/schedule";
import { longDateLabel } from "@/lib/home/week";
import type { PlannedDay, WorkoutCard } from "@/lib/home/workoutsApi";
import { formatDuration } from "@/lib/timer";
import { errorOf, failWith } from "@/lib/api/errors";
import { takeFlash } from "@/lib/workout/scheduleOn";
import { deleteWorkout, duplicateWorkout, planNotice } from "@/lib/workout/clientApi";
import WorkoutCardBody from "./WorkoutCardBody";

export const WORKOUT_TABS = [
  { id: "upcoming", label: "Upcoming", blurb: "Workouts planned for the next two weeks." },
  { id: "extras", label: "Extras", blurb: "Optional sessions outside your plan. They count toward your streak." },
  { id: "backups", label: "Backups", blurb: "Quicker alternatives for busy days. They count toward your streak." },
  { id: "completed", label: "Completed", blurb: "Every workout you have finished, newest first." },
] as const;
type TabId = (typeof WORKOUT_TABS)[number]["id"];

type Done = { id: string; startedAt: string; timezone: string; durationMs: number | null; setCount: number; exerciseNames: string[]; status: string };
type Data =
  | { tab: "upcoming"; days: PlannedDay[]; saved: WorkoutCard[] }
  | { tab: "extras" | "backups"; cards: WorkoutCard[] }
  | { tab: "completed"; sessions: Done[] };

export const HINT_KEY = "trainme.hint.workout-gestures";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) await failWith(res, "Could not load workouts.");
  return (await res.json()) as T;
}

async function loadTab(tab: TabId): Promise<Data> {
  if (tab === "upcoming") {
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return "UTC"; } })();
    const [r, saved] = await Promise.all([
      getJson<{ days: PlannedDay[] }>(`/api/workouts/upcoming?days=14&tz=${encodeURIComponent(tz)}`),
      getJson<WorkoutCard[]>("/api/workouts?kind=main"),
    ]);
    return { tab, days: r.days, saved };
  }
  if (tab === "completed") {
    const all = await getJson<Done[]>("/api/sessions?limit=50");
    return { tab, sessions: all.filter((s) => s.status === "completed") };
  }
  return { tab, cards: await getJson<WorkoutCard[]>(`/api/workouts?kind=${tab === "extras" ? "extra" : "backup"}`) };
}

function Skeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((i) => <div key={i} className="h-[104px] animate-pulse rounded-card bg-surface shadow-soft" />)}
    </div>
  );
}

function Empty({ title, text, cta }: { title: string; text: string; cta?: boolean }) {
  return (
    <div className="rounded-card bg-surface p-6 text-center shadow-soft">
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-[15px] text-muted">{text}</p>
      {cta && (
        <Link href="/templates/new" className="mt-4 inline-flex min-h-12 items-center justify-center rounded-field bg-primary px-6 font-semibold text-primary-ink">
          New workout
        </Link>
      )}
    </div>
  );
}

export default function WorkoutsScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("upcoming");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<WorkoutCard | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const request = useRef(0);

  const load = useCallback((which: TabId) => {
    const id = ++request.current;
    setError(null);
    loadTab(which).then(
      (d) => { if (id === request.current) setData(d); },
      (e: unknown) => { if (id === request.current) setError(errorOf(e, "Could not load workouts.")); },
    );
  }, []);

  useEffect(() => {
    // /workouts?tab=extras|backups|completed (shortcuts on Today).
    const wanted = new URLSearchParams(window.location.search).get("tab");
    const found = WORKOUT_TABS.find((t) => t.id === wanted);
    if (found) setTab(found.id); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);

  useEffect(() => {
    setData(null); // eslint-disable-line react-hooks/set-state-in-effect
    load(tab);
  }, [tab, load]);

  useEffect(() => {
    try { setHint(!localStorage.getItem(HINT_KEY)); } catch { setHint(true); } // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  useEffect(() => { const f = takeFlash(); if (f) setNotice(f); }, []); // eslint-disable-line react-hooks/set-state-in-effect
  const dismissHint = () => {
    setHint(false);
    try { localStorage.setItem(HINT_KEY, "1"); } catch { /* private mode */ }
  };

  const edit = (c: WorkoutCard) => { dismissHint(); router.push(`/templates/${c.id}`); };
  const copy = async (c: WorkoutCard) => {
    setProblem(null);
    try { await duplicateWorkout(c.id); setNotice(`Copied as “${c.name} copy”.`); load(tab); }
    catch (e) { setProblem(e instanceof Error ? e.message : "Could not copy."); }
  };
  const confirmDelete = async () => {
    if (!toDelete) return;
    setDeleting(true);
    setProblem(null);
    try {
      const { removedFromPlan } = await deleteWorkout(toDelete.id);
      setNotice(planNotice(removedFromPlan) ?? `Deleted “${toDelete.name}”.`);
      setToDelete(null);
      load(tab);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Could not delete.");
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const row = (c: WorkoutCard, key: string) => (
    <li key={key}>
      <SwipeRow
        label={c.name}
        open={openRow === key}
        onOpenChange={(o) => { setOpenRow(o ? key : null); if (o) dismissHint(); }}
        onLongPress={() => edit(c)}
        onAction={() => setToDelete(c)}
      >
        <div className="flex items-start">
          <Link href={`/workouts/${c.id}`} className="block min-w-0 flex-1">
            <WorkoutCardBody
              card={c}
              trailing={<span className="h-11 w-11 shrink-0" aria-hidden="true" />}
            />
          </Link>
          <div className="absolute right-1 top-2">
            <MenuButton
              label={`More actions for ${c.name}`} title={c.name}
              items={[
                { label: "Edit", icon: <EditIcon size={22} />, onSelect: () => edit(c) },
                { label: "Duplicate", icon: <CopyIcon size={22} />, onSelect: () => void copy(c) },
                { label: "Delete", icon: <TrashIcon size={22} />, danger: true, onSelect: () => setToDelete(c) },
              ]}
            />
          </div>
        </div>
      </SwipeRow>
    </li>
  );

  const current = WORKOUT_TABS.find((t) => t.id === tab)!;
  let body;
  if (error) {
    body = (
      <div role="alert" className="rounded-card bg-surface p-6 text-center shadow-soft">
        <p className="font-semibold text-danger">{error}</p>
        <button type="button" onClick={() => load(tab)} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-chip px-5 font-semibold">
          <RetryIcon size={18} /> Try again
        </button>
      </div>
    );
  } else if (!data || data.tab !== tab) {
    body = <Skeleton />;
  } else if (data.tab === "upcoming") {
    const today = data.days[0]?.date;
    body = data.days.length === 0 && data.saved.length === 0
      ? <Empty title="No workouts yet" text="Build your first one and it shows up here." cta />
      : (
        <div className="space-y-5">
          {data.days.length === 0 && <p className="rounded-card bg-surface p-4 text-[15px] text-muted shadow-soft">Nothing is planned for the next two weeks. Pick workout days on Today, or schedule a workout from its preview.</p>}
          {data.days.map((d) => (
            <section key={d.date} aria-label={longDateLabel(d.date)} className="space-y-2">
              <h3 className="px-1 text-[14px] font-semibold text-muted">{longDateLabel(d.date)}{d.date === today ? " · next up" : ""}</h3>
              {d.workouts.length === 0
                ? <p className="rounded-card bg-surface p-4 text-[15px] text-muted shadow-soft">Workout day with no workout picked. Choose any saved workout.</p>
                : <ul className="space-y-3">{d.workouts.map((c) => row(c, `${d.date}:${c.id}`))}</ul>}
            </section>
          ))}
          {data.saved.length > 0 && (
            <section aria-label="All workouts" className="space-y-2">
              <h3 className="px-1 text-[14px] font-semibold text-muted">All workouts</h3>
              <ul className="space-y-3">{data.saved.map((c) => row(c, `saved:${c.id}`))}</ul>
            </section>
          )}
        </div>
      );
  } else if (data.tab === "completed") {
    body = data.sessions.length === 0
      ? <Empty title="No finished workouts yet" text="Finish a workout and it shows up here." />
      : (
        <ul className="space-y-3">
          {data.sessions.map((s) => (
            <li key={s.id}>
              <Link href="/progress" className="block rounded-card bg-surface p-4 shadow-soft">
                <p className="truncate text-[17px] font-semibold">{s.exerciseNames.slice(0, 2).join(", ") || "Workout"}{s.exerciseNames.length > 2 ? ` +${s.exerciseNames.length - 2}` : ""}</p>
                <p className="text-[14px] text-muted">
                  {longDateLabel(localDate(s.startedAt, s.timezone))} · {s.durationMs === null ? "—" : formatDuration(s.durationMs)} · {s.setCount} sets
                </p>
              </Link>
            </li>
          ))}
        </ul>
      );
  } else {
    body = data.cards.length === 0
      ? <Empty
          title={`No ${data.tab} yet`}
          text={data.tab === "extras" ? "Make a workout and set its type to Extra." : "Make a short workout and set its type to Backup."}
          cta
        />
      : <ul className="space-y-3">{data.cards.map((c) => row(c, c.id))}</ul>;
  }

  return (
    <>
      <PageHeader
        title="Workouts"
        actions={
          <>
            <Link href="/library" aria-label="Exercise library" title="Exercise library" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-ink shadow-soft">
              <LibraryIcon size={22} />
            </Link>
            <Link href="/templates/new" className="flex h-11 items-center gap-1.5 rounded-full bg-primary pl-3 pr-4 text-[15px] font-semibold text-primary-ink shadow-soft">
              <PlusIcon size={20} weight="bold" /> New workout
            </Link>
          </>
        }
      />

      <div role="tablist" aria-label="Workout lists" className="mx-4 flex border-b border-line">
        {WORKOUT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`wtab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="wpanel"
            onClick={() => { setTab(t.id); setOpenRow(null); }}
            className={`-mb-px min-h-11 flex-1 whitespace-nowrap border-b-2 px-0.5 text-[14px] font-semibold ${
              tab === t.id ? "border-primary text-primary" : "border-transparent text-muted"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="wpanel" aria-labelledby={`wtab-${tab}`} className="space-y-3 px-4 pb-2 pt-4">
        <p className="px-1 text-[15px] text-muted">{current.blurb}</p>
        {hint && (tab === "upcoming" || tab === "extras" || tab === "backups") && (
          <div className="flex items-center gap-2 rounded-field bg-goal pl-4 text-[14px] text-goal-ink">
            <p className="flex-1 py-2">Press and hold to edit · Swipe left to delete</p>
            <button type="button" onClick={dismissHint} aria-label="Dismiss hint" className="flex h-11 w-11 items-center justify-center rounded-full text-[18px] font-semibold">✕</button>
          </div>
        )}
        {notice && (
          <div role="status" className="flex items-center gap-2 rounded-field bg-rest pl-4 text-[14px] text-warn">
            <p className="flex-1 py-2">{notice}</p>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="flex h-11 w-11 items-center justify-center rounded-full text-[18px] font-semibold">✕</button>
          </div>
        )}
        {problem && <p role="alert" className="rounded-field bg-danger-bg px-4 py-2 text-[14px] text-danger">{problem}</p>}
        {body}
      </div>

      {toDelete && (
        <ConfirmDialog
          title="Delete this workout?"
          confirmLabel="Delete" danger busy={deleting}
          onConfirm={() => void confirmDelete()} onCancel={() => setToDelete(null)}
        >
          <p><strong className="font-semibold text-ink">{toDelete.name}</strong> will be removed. Past sessions keep their history.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
