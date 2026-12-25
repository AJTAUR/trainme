"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSyncStatus } from "@/components/SyncProvider";
import { SyncStatusChip } from "@/components/workout/SyncStatusChip";
import { CalendarIcon, CheckIcon, ChevronRightIcon, ClockIcon, CloseIcon, DumbbellIcon, FlameIcon, PlusIcon, SettingsIcon } from "@/components/icons";
import { useSettings } from "@/hooks/useSettings";
import StreakCard, { type StreakData } from "@/components/StreakCard";
import WeekStrip from "@/components/WeekStrip";
import WeeklyDaysEditor from "./WeeklyDaysEditor";
import WorkoutCardBody from "@/components/workouts/WorkoutCardBody";
import type { PlannedDay } from "@/lib/home/workoutsApi";
import { addDays, isScheduled, localDate, type Override, type ScheduleVersion } from "@/lib/schedule";
import { completedDates, dayState } from "@/lib/home/dayState";
import { addWeeks, longDateLabel, monthsBetween, weekStart as weekStartOf } from "@/lib/home/week";
import { formatDuration } from "@/lib/timer";
import { errorOf, failWith } from "@/lib/api/errors";

type Schedule = { versions: ScheduleVersion[]; overrides: Override[]; today: string; timezone: string };
type SessionRow = {
  id: string; status: string; startedAt: string; timezone: string; durationMs: number | null; setCount: number; exerciseNames: string[];
};
type TemplateLite = { id: string; name: string; count: number };
/** `schedule` is null when only the schedule call failed (its plain-words reason is in `scheduleError`): the streak still shows. */
type Data = { schedule: Schedule | null; scheduleError: string | null; streak: StreakData; sessions: SessionRow[]; templates: TemplateLite[]; planned: PlannedDay[] };

const SESSION_PAGE = 30;
const DEFAULT_GOAL = "Be able to be more flexible and light";

const tzQuery = () => {
  try { return `?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`; } catch { return ""; }
};

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) await failWith(res, "Could not load. Check your connection and try again.");
  return res.json() as Promise<T>;
}

async function postSchedule(body: unknown): Promise<void> {
  const res = await fetch(`/api/schedule${tzQuery()}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) await failWith(res, "Could not save");
}

async function fetchAll(): Promise<Data | Error> {
  // Schedule first: it may create the settings row from the client tz; the rest read the stored one.
  const scheduled = await getJson<Schedule>(`/api/schedule${tzQuery()}`).then((v) => ({ v }), (e: unknown) => ({ e }));
  try {
    const [streak, sessions, templates] = await Promise.all([
      getJson<StreakData>("/api/streak"), getJson<SessionRow[]>(`/api/sessions?limit=${SESSION_PAGE}`), getJson<{ id: string; name?: string; items?: unknown[] }[]>("/api/templates"),
    ]);
    if ("e" in scheduled) {
      // Only the schedule failed (e.g. the app needs its update): the streak and everything else still show.
      return { schedule: null, scheduleError: errorOf(scheduled.e, "Could not load your schedule."), streak, sessions, planned: [], templates: [] };
    }
    // The planned workouts of the next two weeks; Today still works without them (older database, offline).
    const planned = await getJson<{ days?: PlannedDay[] }>(`/api/workouts/upcoming?days=14${tzQuery().replace("?", "&")}`)
      .then((r) => (Array.isArray(r?.days) ? r.days : []), () => [] as PlannedDay[]);
    return { schedule: scheduled.v, scheduleError: null, streak, sessions, planned, templates: templates.map((t) => ({ id: t.id, name: t.name ?? "Workout", count: t.items?.length ?? 0 })) };
  } catch (e) {
    return new Error(errorOf(e, "Could not load. Check your connection and try again."));
  }
}

/** First local date NOT guaranteed to be in the recent-sessions list ("" when the list holds every session). */
function coverageStart(sessions: SessionRow[]): string {
  if (sessions.length < SESSION_PAGE) return "";
  return sessions.map((x) => localDate(x.startedAt, x.timezone)).reduce((a, b) => (b < a ? b : a));
}

export default function HomeScreen() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const { ownerEmail, settings } = useSettings();
  // null = follow "today" (so the screen stays right across midnight); a date once the user picks one.
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [weekOverride, setWeekOverride] = useState<string | null>(null);
  // Completed local dates per YYYY-MM, for weeks older than the recent-sessions window.
  const [cal, setCal] = useState<Record<string, string[]>>({});
  const calInflight = useRef(new Set<string>());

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
  // Weeks beyond the recent-sessions window get their done-days from the per-month calendar endpoint.
  const todayNow = data?.schedule?.today ?? null;
  const sessionsNow = data?.sessions ?? null;
  const visibleWeek = weekOverride ?? (todayNow ? weekStartOf(todayNow) : null);
  const coveredFrom = sessionsNow === null ? null : coverageStart(sessionsNow);
  useEffect(() => {
    if (!visibleWeek || coveredFrom === null) return;
    for (const m of monthsBetween(addWeeks(visibleWeek, -1), addDays(addWeeks(visibleWeek, 1), 6))) {
      if (`${m}-01` > coveredFrom || calInflight.current.has(m)) continue;
      calInflight.current.add(m);
      void fetch(`/api/sessions/calendar?month=${m}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error("calendar"))))
        .then((b: { completed?: unknown }) => {
          if (Array.isArray(b.completed)) setCal((c) => ({ ...c, [m]: b.completed as string[] }));
        })
        .catch(() => undefined)
        .finally(() => { calInflight.current.delete(m); });
    }
  }, [visibleWeek, coveredFrom]);

  const showSync = (pending ?? 0) > 0 || (dead ?? 0) > 0;

  const mutate = useCallback(async (bodies: unknown[]) => {
    setBusy(true); setError(null);
    try {
      for (const b of bodies) await postSchedule(b);
      setPicking(false);
    } catch (e) {
      setError(errorOf(e, "Could not save"));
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

  const { schedule, streak, sessions, templates, planned } = data;
  if (!schedule) {
    return (
      <>
        {renderHeader(streak.current)}
        <div className="space-y-4 px-4 pb-4">
          <p role="alert" className="rounded-card bg-danger-bg p-4 text-[15px] text-danger">{data.scheduleError}</p>
          <button type="button" onClick={() => void load()} className="min-h-11 rounded-full bg-chip px-5 font-semibold">Try again</button>
          <StreakCard streak={streak} />
        </div>
      </>
    );
  }
  const { today, versions, overrides } = schedule;
  const credited = completedDates(sessions);
  for (const dates of Object.values(cal)) for (const d of dates) credited.add(d);
  const selected = selectedDate ?? today;
  const isToday = selected === today;
  const isPast = selected < today;
  const currentWeekStart = weekStartOf(today);
  const shownWeek = weekOverride ?? currentWeekStart;
  const coverage = coverageStart(sessions);
  const pendingDay = (d: string) => d <= coverage && cal[d.slice(0, 7)] === undefined;
  const firstRun = versions.length === 0;
  const startHref = templates.length === 1 ? `/play?start=${templates[0].id}` : "/play";
  const selScheduled = isScheduled(selected, versions, overrides);
  const selDone = credited.has(selected);
  const selSessions = sessions.filter((x) => x.status === "completed" && localDate(x.startedAt, x.timezone) === selected);
  const currentWeekdays = [...(versions.length ? versions.reduce((a, b) => (b.effectiveFrom > a.effectiveFrom ? b : a)) : { weekdays: [] }).weekdays];
  const lastDone = sessions.find((s) => s.status === "completed");
  const stateOf = (d: string) => dayState(d, today, versions, overrides, credited);
  const toggleDay = (d: string) => void mutate([{ override: { date: d, scheduled: !isScheduled(d, versions, overrides) } }]);
  const selectDay = (d: string) => { setSelectedDate(d); setPicking(false); setError(null); };
  const jumpToToday = () => { setWeekOverride(null); selectDay(today); };
  const moveTo = (d: string) => void mutate([{ move: { from: today, to: d } }]);
  const plannedWorkouts = planned.find((d) => d.date === selected)?.workouts ?? [];
  const workoutName = plannedWorkouts.length === 1 ? plannedWorkouts[0].name : templates.length === 1 ? templates[0].name : "Your workout";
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
          <p className="mt-0.5 text-[17px] font-semibold leading-snug">{settings?.goal || DEFAULT_GOAL}</p>
        </section>

        <div className="flex items-center justify-between gap-3 px-5">
          <h2 className={`min-w-0 truncate font-bold leading-9 tracking-tight ${isToday ? "text-[28px]" : "text-[22px]"}`}>{isToday ? "Today" : longDateLabel(selected)}</h2>
          <Link href="/progress" aria-label="Open calendar" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-soft">
            <CalendarIcon size={22} />
          </Link>
        </div>

        <WeekStrip
          today={today} weekStart={shownWeek} onWeekChange={(w) => setWeekOverride(w === currentWeekStart ? null : w)}
          selected={selected} onSelect={selectDay} stateOf={stateOf} pending={pendingDay}
          currentWeekStart={currentWeekStart} onJumpToToday={jumpToToday}
        />

        <section aria-label={isToday ? "Today" : longDateLabel(selected)} className="space-y-3 px-4">
          <h2 className="px-1 text-[13px] font-semibold uppercase tracking-wide text-muted">{isPast ? "Workout" : "To Do"}</h2>
          {showSync && <SyncStatusChip pendingLabel="Workout saved on this phone, syncing…" />}
          {selDone ? (
            <div className="rounded-card bg-success/10 p-4 text-success">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-success text-white"><CheckIcon size={22} weight="bold" /></span>
                <div className="min-w-0">
                  <p className="text-lg font-bold">{selScheduled ? "Workout done" : "Bonus workout done"}</p>
                  {selSessions[0] && (
                    <p className="text-sm opacity-80">
                      {selSessions[0].durationMs === null ? "—" : formatDuration(selSessions[0].durationMs)} · {selSessions[0].setCount} sets
                    </p>
                  )}
                </div>
              </div>
              {selSessions[0]?.exerciseNames.length ? <p className="mt-2 text-sm opacity-80">{selSessions[0].exerciseNames.join(", ")}</p> : null}
            </div>
          ) : selScheduled && isPast ? (
            <div className="flex items-center gap-3 rounded-card bg-danger-bg p-4 text-danger">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-danger text-white"><CloseIcon size={18} weight="bold" /></span>
              <div>
                <p className="text-lg font-bold">Missed</p>
                <p className="text-sm opacity-80">{workoutName} was planned but not logged.</p>
              </div>
            </div>
          ) : selScheduled ? (
            <>
              {plannedWorkouts.length > 0 ? plannedWorkouts.map((w) => (
                <div key={w.id} className="overflow-hidden rounded-card bg-surface shadow-soft">
                  <Link href={`/workouts/${w.id}`} className="block active:bg-chip" aria-label={`${w.name}, preview`}>
                    <WorkoutCardBody card={w} />
                  </Link>
                  {isToday && (
                    <div className="px-4 pb-4">
                      <Link href={`/play?start=${w.id}`} className="flex min-h-12 w-full items-center justify-center rounded-field bg-primary text-base font-semibold text-primary-ink">
                        Start workout
                      </Link>
                    </div>
                  )}
                </div>
              )) : (
              <div className="rounded-card bg-surface p-4 shadow-soft">
                <div className="flex items-center gap-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-field bg-primary/10 text-primary"><DumbbellIcon size={24} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[17px] font-semibold">{workoutName}</p>
                    <p className="text-sm text-muted">{isToday ? workoutMeta : `Planned · ${workoutMeta}`}</p>
                  </div>
                  <ChevronRightIcon size={20} className="text-muted" />
                </div>
                {isToday && (
                  <Link href={startHref} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-field bg-primary text-base font-semibold text-primary-ink">
                    Start workout
                  </Link>
                )}
              </div>
              )}
              {isToday && (
                <button
                  type="button" onClick={() => setPicking((p) => !p)}
                  className="flex min-h-11 w-full items-center justify-center rounded-full bg-surface text-[15px] font-semibold shadow-soft"
                >
                  Move Workouts
                </button>
              )}
              {isToday && picking && (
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
              <p className="mt-1 text-[15px] text-muted">
                {isPast ? "Nothing was planned this day." : isToday ? "No workouts scheduled today. Take time to rest and recharge." : "Nothing planned yet."}
              </p>
              {isToday && <Link href={startHref} className="mt-4 flex min-h-12 items-center justify-center rounded-field bg-chip font-semibold">Train anyway (bonus)</Link>}
            </div>
          )}
          {!isPast && !selDone && (
            <button
              type="button" onClick={() => toggleDay(selected)} disabled={busy}
              className="flex min-h-11 w-full items-center justify-center rounded-full bg-surface text-[15px] font-semibold shadow-soft disabled:opacity-50"
            >
              {selScheduled ? "Unplan this day" : "Plan this day"}
            </button>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </section>

        <nav aria-label="Extras and backups" className="grid grid-cols-2 gap-3 px-4">
          <Link href="/workouts?tab=extras" className="flex min-h-14 items-center gap-3 rounded-card bg-surface px-4 shadow-soft active:bg-chip">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary"><PlusIcon size={20} weight="bold" /></span>
            <span className="text-[16px] font-semibold">Extras</span>
          </Link>
          <Link href="/workouts?tab=backups" className="flex min-h-14 items-center gap-3 rounded-card bg-surface px-4 shadow-soft active:bg-chip">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary"><ClockIcon size={20} /></span>
            <span className="text-[16px] font-semibold">Backups</span>
          </Link>
        </nav>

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
