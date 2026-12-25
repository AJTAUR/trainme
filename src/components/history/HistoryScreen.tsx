"use client";

import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/shell/PageHeader";
import StreakCard, { type StreakData } from "@/components/StreakCard";
import HistoryCalendar, { type CalendarMark } from "@/components/HistoryCalendar";
import { addDays, isScheduled, localDate, type Override, type ScheduleVersion } from "@/lib/schedule";
import { formatDuration } from "@/lib/timer";

type Schedule = { versions: ScheduleVersion[]; overrides: Override[]; today: string; timezone: string };
type Row = {
  id: string; status: "active" | "paused" | "completed" | "abandoned"; startedAt: string; timezone: string;
  durationMs: number | null; setCount: number; exerciseNames: string[];
};
type SetRow = { setNumber: number; actualReps: number | null; actualWeight: number | null; unit: string; durationSec: number | null; distance: number | null };
type Detail = Row & { exercises: { id: string; label: string; swappedOut: boolean; sets: SetRow[] }[] };

const PAGE = 30;

const fmtSet = (s: SetRow): string => {
  const parts: string[] = [];
  if (s.actualWeight !== null) parts.push(`${s.actualWeight} ${s.unit}${s.actualReps !== null ? ` × ${s.actualReps}` : ""}`);
  else if (s.actualReps !== null) parts.push(`${s.actualReps} reps`);
  if (s.durationSec !== null) parts.push(formatDuration(s.durationSec * 1000));
  if (s.distance !== null) parts.push(`${s.distance}`);
  return parts.join(" · ") || "—";
};

const BADGE: Record<Row["status"], string> = {
  completed: "bg-success/15 text-success", abandoned: "bg-rest text-warn", active: "bg-goal text-goal-ink", paused: "bg-goal text-goal-ink",
};

export default function HistoryScreen() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [cal, setCal] = useState<{ month: string; completed: Set<string>; abandoned: Set<string> } | null>(null);
  const [calVersion, setCalVersion] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streak, setStreak] = useState<StreakData | null>(null);

  const load = useCallback(async (offset: number) => {
    const res = await fetch(`/api/sessions?limit=${PAGE}&offset=${offset}`);
    if (!res.ok) throw new Error("Could not load history");
    const page = (await res.json()) as Row[];
    setRows((cur) => (offset === 0 ? page : [...(cur ?? []), ...page]));
    setMore(page.length === PAGE);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [, sres] = await Promise.all([load(0), fetch("/api/schedule")]);
        if (sres.ok) {
          const s = (await sres.json()) as Schedule;
          setSchedule(s);
          setMonth(s.today.slice(0, 7));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load history");
      }
    })();
  }, [load]);

  useEffect(() => {
    let alive = true;
    void fetch("/api/streak")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("streak"))))
      .then((s: Partial<StreakData>) => {
        if (alive && typeof s.current === "number" && typeof s.longest === "number" && typeof s.total === "number") {
          setStreak({ current: s.current, longest: s.longest, total: s.total, bonus: s.bonus ?? 0, daysSinceLastMiss: s.daysSinceLastMiss ?? null });
        }
      })
      .catch(() => { /* the card simply stays hidden */ });
    return () => { alive = false; };
  }, [calVersion]);

  useEffect(() => {
    if (!month) return;
    let alive = true;
    void fetch(`/api/sessions/calendar?month=${month}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("calendar"))))
      .then((c: { completed: string[]; abandoned: string[] }) => {
        if (alive) setCal({ month, completed: new Set(c.completed), abandoned: new Set(c.abandoned) });
      })
      .catch(() => { /* leave the month unmarked rather than guess */ });
    return () => { alive = false; };
  }, [month, calVersion]);

  const open = async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`);
    if (res.ok) setDetail((await res.json()) as Detail);
  };
  const remove = async (id: string) => {
    if (!window.confirm("Delete this workout? Your streak will be recalculated.")) return;
    const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    if (!res.ok) { setError("Could not delete"); return; }
    setDetail(null);
    setCalVersion((v) => v + 1);
    await load(0);
  };

  if (error && !rows) return <><PageHeader title="Progress" /><p role="alert" className="px-5 text-danger">{error}</p></>;
  if (!rows) return <><PageHeader title="Progress" /><p className="px-5 text-muted">Loading…</p></>;

  // Month data comes from the server; until it has loaded no past day is judged (never a false "missed").
  const loaded = cal !== null && cal.month === month;
  const markOf = (d: string): CalendarMark => {
    const sched = !!schedule && isScheduled(d, schedule.versions, schedule.overrides);
    if (loaded && cal.completed.has(d)) return "completed";
    if (!schedule || !sched) return loaded && cal.abandoned.has(d) ? "abandoned" : "none";
    if (d >= schedule.today) return "scheduled";
    return loaded ? "missed" : "none";
  };
  const abandonedOf = (d: string) => loaded && cal.abandoned.has(d) && markOf(d) === "missed";
  const shift = (n: number) => setMonth((m) => (m ? addDays(`${m}-01`, n > 0 ? 32 : -1).slice(0, 7) : m));

  return (
    <>
      <PageHeader title="Progress" subtitle="Your streak, your calendar, your sessions." />
      <div className="space-y-4 px-4 pb-2">
        {streak && <StreakCard streak={streak} />}
        {month && <HistoryCalendar month={month} markOf={markOf} abandonedOf={abandonedOf} loading={!loaded} onPrev={() => shift(-1)} onNext={() => shift(1)} />}
        {error && <p role="alert" className="text-danger">{error}</p>}
        <h2 className="px-1 pt-1 text-[13px] font-semibold uppercase tracking-wide text-muted">Recent sessions</h2>
        {rows.length === 0 && (
          <p className="rounded-card bg-surface p-5 text-center text-muted shadow-soft">No workouts yet. Finish one and it shows up here.</p>
        )}
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                aria-label={r.exerciseNames.join(", ") || "Workout"}
                onClick={() => void open(r.id)}
                className="flex min-h-16 w-full items-center justify-between gap-3 rounded-card bg-surface p-4 text-left shadow-soft"
              >
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold">{localDate(r.startedAt, r.timezone)}</span>
                  <span className="mt-0.5 block truncate text-sm text-muted">{r.exerciseNames.join(", ") || "No exercises"} · {r.setCount} sets</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1 text-xs">
                  <span className="text-[15px] font-semibold tabular-nums">{r.durationMs === null ? "—" : formatDuration(r.durationMs)}</span>
                  <span className={`rounded-full px-2 py-0.5 font-semibold ${BADGE[r.status]}`}>{r.status === "abandoned" ? "Abandoned" : r.status === "completed" ? "Completed" : "In progress"}</span>
                  {r.status === "abandoned" && <span className="text-warn">Not counted</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {more && <button type="button" className="min-h-12 w-full rounded-field bg-surface font-semibold shadow-soft" onClick={() => void load(rows.length)}>Load more</button>}
      </div>

      {detail && (
        <div
          role="dialog" aria-label="Workout details"
          className="fixed inset-0 z-[60] mx-auto flex max-w-[560px] flex-col bg-canvas"
          style={{ paddingLeft: "var(--safe-left)", paddingRight: "var(--safe-right)" }}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2" style={{ paddingTop: "calc(var(--safe-top) + 8px)" }}>
            <h2 className="truncate text-[22px] font-bold">{localDate(detail.startedAt, detail.timezone)}</h2>
            <button type="button" onClick={() => setDetail(null)} className="min-h-11 min-w-11 rounded-full bg-chip px-4 font-semibold">Close</button>
          </div>
          <div className="page-body px-4" style={{ paddingBottom: "calc(var(--safe-bottom) + 24px)" }}>
            <p className="text-sm text-muted">
              Total {detail.durationMs === null ? "—" : formatDuration(detail.durationMs)}
              {detail.status === "abandoned" && " · Not counted"}
            </p>
            {detail.exercises.map((e) => (
              <section key={e.id} className="mt-3 rounded-card bg-surface p-4 shadow-soft">
                <h3 className={`font-semibold ${e.swappedOut ? "text-muted" : ""}`}>{e.label}</h3>
                <ol className="mt-1.5 space-y-1 text-[15px]">
                  {e.sets.map((s) => <li key={s.setNumber}>{s.setNumber}. {fmtSet(s)}</li>)}
                  {e.sets.length === 0 && <li className="text-muted">No sets logged</li>}
                </ol>
              </section>
            ))}
            <button type="button" onClick={() => void remove(detail.id)} className="mt-5 min-h-12 w-full rounded-field border border-danger font-semibold text-danger">
              Delete workout
            </button>
          </div>
        </div>
      )}
    </>
  );
}
