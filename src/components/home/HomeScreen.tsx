"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSyncStatus } from "@/components/SyncProvider";
import { SyncStatusChip } from "@/components/workout/SyncStatusChip";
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
type Data = { schedule: Schedule; streak: StreakData; sessions: SessionRow[]; templateIds: string[] };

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
      getJson<StreakData>("/api/streak"), getJson<SessionRow[]>("/api/sessions?limit=30"), getJson<{ id: string }[]>("/api/templates"),
    ]);
    return { schedule, streak, sessions, templateIds: templates.map((t) => t.id) };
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

  if (loadError) return <p role="alert" className="text-red-400">{loadError}</p>;
  if (!data) return <p className="text-slate-400">Loading…</p>;

  const { schedule, streak, sessions, templateIds } = data;
  const { today, versions, overrides } = schedule;
  const credited = completedDates(sessions);
  const firstRun = versions.length === 0;
  const startHref = templateIds.length === 1 ? `/workout?start=${templateIds[0]}` : "/workout";
  const todayScheduled = isScheduled(today, versions, overrides);
  const doneToday = credited.has(today);
  const currentWeekdays = [...(versions.length ? versions.reduce((a, b) => (b.effectiveFrom > a.effectiveFrom ? b : a)) : { weekdays: [] }).weekdays];
  const lastDone = sessions.find((s) => s.status === "completed");
  const stateOf = (d: string) => dayState(d, today, versions, overrides, credited);
  const toggleDay = (d: string) => void mutate([{ override: { date: d, scheduled: !isScheduled(d, versions, overrides) } }]);
  const moveTo = (d: string) => void mutate([{ move: { from: today, to: d } }]);
  const bigBtn = "flex min-h-16 w-full items-center justify-center rounded-xl text-lg font-semibold";

  const editor = (
    <WeeklyDaysEditor
      key={currentWeekdays.join(",")}
      initial={currentWeekdays} firstRun={firstRun} saving={busy} error={error}
      onSave={(weekdays) => void mutate([{ weekdays }])}
    />
  );
  if (firstRun) return <div className="space-y-4">{editor}</div>;

  return (
    <div className="space-y-4">
      <section aria-label="Today" className="rounded-xl bg-slate-900 p-3">
        <h2 className="text-sm text-slate-400">Today</h2>
        {showSync && (
          <div className="mt-2"><SyncStatusChip pendingLabel="Workout saved on this phone, syncing…" /></div>
        )}
        {doneToday ? (
          <p className="py-3 text-center text-xl font-semibold text-emerald-400">Workout done</p>
        ) : todayScheduled ? (
          <>
            <Link href={startHref} className={`${bigBtn} mt-2 bg-sky-600`}>Start workout</Link>
            <button type="button" onClick={() => setPicking((p) => !p)} className="mt-2 min-h-12 w-full rounded-lg bg-slate-800 text-sm">
              Move today&apos;s workout
            </button>
            {picking && (
              <div className="mt-2 grid grid-cols-4 gap-1" role="group" aria-label="Move to">
                {Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).map((d) => (
                  <button
                    key={d} type="button" onClick={() => moveTo(d)}
                    disabled={busy || isScheduled(d, versions, overrides)}
                    aria-label={isScheduled(d, versions, overrides) ? `${d.slice(5)} (already scheduled)` : d.slice(5)}
                    className="min-h-12 rounded-lg bg-slate-800 text-xs disabled:opacity-40"
                  >
                    {d.slice(5)}
                    {isScheduled(d, versions, overrides) && <span className="block text-[9px]">scheduled</span>}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <p className="py-2 text-center text-xl font-semibold">Rest day</p>
            <Link href={startHref} className="flex min-h-12 items-center justify-center rounded-lg bg-slate-800 text-sm">Train anyway (bonus)</Link>
          </>
        )}
        {error && <p role="alert" className="mt-1 text-sm text-red-400">{error}</p>}
      </section>

      <StreakCard streak={streak} />
      <WeekStrip today={today} stateOf={stateOf} onToggle={toggleDay} busy={busy} />

      <p className="text-sm text-slate-400">
        {lastDone
          ? `Last workout: ${localDate(lastDone.startedAt, lastDone.timezone)} · ${lastDone.durationMs === null ? "—" : formatDuration(lastDone.durationMs)} · ${lastDone.setCount} sets`
          : "No workouts yet"}
      </p>

      {editor}
    </div>
  );
}
