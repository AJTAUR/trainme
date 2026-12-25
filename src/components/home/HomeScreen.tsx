"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSyncStatus } from "@/components/SyncProvider";
import { SyncStatusChip } from "@/components/workout/SyncStatusChip";
import { CalendarIcon, CheckIcon, ChevronRightIcon, DumbbellIcon, FlameIcon, SettingsIcon } from "@/components/icons";
import { useSettings } from "@/hooks/useSettings";
import StreakCard, { type StreakData } from "@/components/StreakCard";
import WeekStrip from "@/components/WeekStrip";
import WeeklyDaysEditor from "./WeeklyDaysEditor";
import { addDays, isScheduled, localDate, type Override, type ScheduleVersion } from "@/lib/schedule";
import { completedDates, dayState } from "@/lib/home/dayState";
import { formatDuration } from "@/lib/timer";

type Schedule = { versions: ScheduleVersion[]; overrides: Override[]; today: string; timezone: string };
type SessionRow = {
  id: string; status: string; startedAt: string; timezone: string; durationMs: number | null; setCount: number; exerciseNames: string[];
};
type TemplateLite = { id: string; name: string; count: number };
type Data = { schedule: Schedule; streak: StreakData; sessions: SessionRow[]; templates: TemplateLite[] };

const DEFAULT_GOAL = "Be able to be more flexible and light";

const tzQuery = () => {
  try { return `?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`; } catch { return ""; }
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return res.json() as Promise<T>;
}

async function postSchedule(body: unknown): Promise<void> {
  const res = await fetch(`/api/schedule${tzQuery()}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not save");
}

async function fetchAll(): Promise<Data | Error> {
  try {
    // Schedule first: it may create the settings row from the client tz; the rest read the stored one.
    const schedule = await getJson<Schedule>(`/api/schedule${tzQuery()}`);
    const [streak, sessions, templates] = await Promise.all([
      getJson<StreakData>("/api/streak"), getJson<SessionRow[]>("/api/sessions?limit=30"), getJson<{ id: string; name?: string; items?: unknown[] }[]>("/api/templates"),
    ]);
    return { schedule, streak, sessions, templates: templates.map((t) => ({ id: t.id, name: t.name ?? "Workout", count: t.items?.length ?? 0 })) };
  } catch (e) {
    return e instanceof Error ? e : new Error("Could not load");
  }
}

export default function HomeScreen() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const { ownerEmail } = useSettings();

  const apply = useCallback((d: Data | Error) => {
    if (d instanceof Error) setLoadError(d.message);
    else { setData(d); setLoadError(null); }
  }, []);
  const load = useCallback(() => fetchAll().then(apply), [apply]);
  useEffect(() => {
    let alive = true;
    void fetchAll().then((d) => { if (alive) apply(d); });
    return () => { alive = false; };
  }, [apply]);

  // A workout finished offline (or a moment ago) is in the local queue; once it has
  // uploaded, re-read so "Workout done" and the streak catch up without a reload.
  const { pending, dead } = useSyncStatus();
  const prevPending = useRef(pending);
  useEffect(() => {
    const prev = prevPending.current;
    prevPending.current = pending;
    if (prev !== null && prev > 0 && pending === 0) void load();
  }, [pending, load]);

  // Coming back to the app (Home Screen app resumed) also refreshes.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);
  const showSync = (pending ?? 0) > 0 || (dead ?? 0) > 0;

  const mutate = useCallback(async (bodies: unknown[]) => {
    setBusy(true); setError(null);
    try {
      for (const b of bodies) await postSchedule(b);
      setPicking(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      // Always re-sync with the server, even after a failure (it may have partially applied).
      await load();
      setBusy(false);
    }
  }, [load]);

  const renderHeader = (streakNow: number | null) => (
    <header className="flex items-center gap-3 px-5 pb-3" style={{ paddingTop: "calc(var(--safe-top) + 14px)" }}>
      <span
        aria-hidden
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-[17px] font-bold text-primary-ink"
      >
        {(ownerEmail?.trim()[0] ?? "T").toUpperCase()}
      </span>
      <div className="flex-1">
        {streakNow !== null && (
          <span
            aria-label={`Streak ${streakNow}`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface px-3 text-[15px] font-bold shadow-soft"
          >
            <FlameIcon size={20} weight="fill" className="text-flame" />
            <span className="tabular-nums">{streakNow}</span>
          </span>
        )}
      </div>
      <Link href="/settings" aria-label="Settings" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-ink shadow-soft">
        <SettingsIcon size={22} />
      </Link>
    </header>
  );

  if (loadError) return <>{renderHeader(null)}<p role="alert" className="px-5 text-danger">{loadError}</p></>;
  if (!data) return <>{renderHeader(null)}<p className="px-5 text-muted">Loading…</p></>;

  const { schedule, streak, sessions, templates } = data;
  const { today, versions, overrides } = schedule;
  const credited = completedDates(sessions);
  const firstRun = versions.length === 0;
  const startHref = templates.length === 1 ? `/workout?start=${templates[0].id}` : "/workout";
  const todayScheduled = isScheduled(today, versions, overrides);
  const doneToday = credited.has(today);
  const currentWeekdays = [...(versions.length ? versions.reduce((a, b) => (b.effectiveFrom > a.effectiveFrom ? b : a)) : { weekdays: [] }).weekdays];
  const lastDone = sessions.find((s) => s.status === "completed");
  const stateOf = (d: string) => dayState(d, today, versions, overrides, credited);
  const toggleDay = (d: string) => void mutate([{ override: { date: d, scheduled: !isScheduled(d, versions, overrides) } }]);
  const moveTo = (d: string) => void mutate([{ move: { from: today, to: d } }]);
  const workoutName = templates.length === 1 ? templates[0].name : "Your workout";
  const workoutMeta = templates.length === 1
    ? `${templates[0].count} ${templates[0].count === 1 ? "exercise" : "exercises"}`
    : `${templates.length} saved ${templates.length === 1 ? "workout" : "workouts"}`;

  const editor = (
    <WeeklyDaysEditor
      key={currentWeekdays.join(",")}
      initial={currentWeekdays} firstRun={firstRun} saving={busy} error={error}
      onSave={(weekdays) => void mutate([{ weekdays }])}
    />
  );
  if (firstRun) {
    return (
      <>
        {renderHeader(null)}
        <div className="space-y-4 px-4 pb-4">{editor}</div>
      </>
    );
  }

  return (
    <>
      {renderHeader(streak.current)}
      <div className="space-y-5 pb-2">
        <section aria-label="Goal" className="mx-4 rounded-card bg-goal px-4 py-3.5 text-goal-ink">
          <p className="text-xs font-semibold uppercase tracking-wide opacity-70">Your goal</p>
          <p className="mt-0.5 text-[17px] font-semibold leading-snug">{DEFAULT_GOAL}</p>
        </section>

        <div className="flex items-center justify-between px-5">
          <h2 className="text-[28px] font-bold leading-9 tracking-tight">Today</h2>
          <Link href="/progress" aria-label="Open calendar" className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-ink shadow-soft">
            <CalendarIcon size={22} />
          </Link>
        </div>

        <WeekStrip today={today} stateOf={stateOf} onToggle={toggleDay} busy={busy} />

        <section aria-label="Today" className="space-y-3 px-4">
          <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted">To Do</h2>
          {showSync && <SyncStatusChip pendingLabel="Workout saved on this phone, syncing…" />}
          {doneToday ? (
            <div className="flex items-center gap-3 rounded-card bg-success/10 p-4 text-success">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-success text-white"><CheckIcon size={22} weight="bold" /></span>
              <p className="text-lg font-bold">Workout done</p>
            </div>
          ) : todayScheduled ? (
            <>
              <div className="rounded-card bg-surface p-4 shadow-soft">
                <div className="flex items-center gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-field bg-primary/10 text-primary"><DumbbellIcon size={24} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[17px] font-semibold">{workoutName}</p>
                    <p className="text-sm text-muted">{workoutMeta}</p>
                  </div>
                  <ChevronRightIcon size={20} className="text-muted" />
                </div>
                <Link href={startHref} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-field bg-primary text-base font-semibold text-primary-ink">
                  Start workout
                </Link>
              </div>
              <button
                type="button" onClick={() => setPicking((p) => !p)}
                className="flex min-h-11 w-full items-center justify-center rounded-full bg-surface text-[15px] font-semibold shadow-soft"
              >
                Move today&apos;s workout
              </button>
              {picking && (
                <div className="grid grid-cols-4 gap-2" role="group" aria-label="Move to">
                  {Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).map((d) => (
                    <button
                      key={d} type="button" onClick={() => moveTo(d)}
                      disabled={busy || isScheduled(d, versions, overrides)}
                      aria-label={isScheduled(d, versions, overrides) ? `${d.slice(5)} (already scheduled)` : d.slice(5)}
                      className="min-h-12 rounded-field bg-surface text-sm font-medium shadow-soft disabled:opacity-40"
                    >
                      {d.slice(5)}
                      {isScheduled(d, versions, overrides) && <span className="block text-[10px] text-muted">scheduled</span>}
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="rounded-card bg-surface p-5 text-center shadow-soft">
              <p className="text-xl font-bold">Rest day</p>
              <p className="mt-1 text-[15px] text-muted">No workouts scheduled today. Take time to rest and recharge.</p>
              <Link href={startHref} className="mt-4 flex min-h-12 items-center justify-center rounded-field bg-chip font-semibold">Train anyway (bonus)</Link>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </section>

        <div className="space-y-4 px-4">
          <StreakCard streak={streak} />
          <p className="px-1 text-sm text-muted">
            {lastDone
              ? `Last workout: ${localDate(lastDone.startedAt, lastDone.timezone)} · ${lastDone.durationMs === null ? "—" : formatDuration(lastDone.durationMs)} · ${lastDone.setCount} sets`
              : "No workouts yet"}
          </p>
          {editor}
        </div>
      </div>
    </>
  );
}
