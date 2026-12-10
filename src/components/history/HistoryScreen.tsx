"use client";

import { useCallback, useEffect, useState } from "react";
import HistoryCalendar, { type CalendarMark } from "@/components/HistoryCalendar";
import { addDays, isScheduled, localDate, type Override, type ScheduleVersion } from "@/lib/schedule";
import { abandonedDates, completedDates } from "@/lib/home/dayState";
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
  completed: "bg-emerald-700", abandoned: "bg-amber-700", active: "bg-sky-700", paused: "bg-sky-700",
};

export default function HistoryScreen() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const open = async (id: string) => {
    const res = await fetch(`/api/sessions/${id}`);
    if (res.ok) setDetail((await res.json()) as Detail);
  };
  const remove = async (id: string) => {
    if (!window.confirm("Delete this workout? Your streak will be recalculated.")) return;
    const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    if (!res.ok) { setError("Could not delete"); return; }
    setDetail(null);
    await load(0);
  };

  if (error && !rows) return <p role="alert" className="text-red-400">{error}</p>;
  if (!rows) return <p className="text-slate-400">Loading…</p>;

  const done = completedDates(rows);
  const aband = abandonedDates(rows);
  const markOf = (d: string): CalendarMark => {
    if (done.has(d)) return "completed";
    if (aband.has(d)) return "abandoned";
    if (!schedule || !isScheduled(d, schedule.versions, schedule.overrides)) return "none";
    return d < schedule.today ? "missed" : "scheduled";
  };
  const shift = (n: number) => setMonth((m) => (m ? addDays(`${m}-01`, n > 0 ? 32 : -1).slice(0, 7) : m));

  return (
    <div className="space-y-4">
      {month && <HistoryCalendar month={month} markOf={markOf} onPrev={() => shift(-1)} onNext={() => shift(1)} />}
      {error && <p role="alert" className="text-red-400">{error}</p>}
      {rows.length === 0 && <p className="text-slate-400">No workouts yet.</p>}
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              aria-label={r.exerciseNames.join(", ") || "Workout"}
              onClick={() => void open(r.id)}
              className="flex min-h-14 w-full items-center justify-between gap-2 rounded-xl bg-slate-900 p-3 text-left"
            >
              <span>
                <span className="block text-sm font-medium">{localDate(r.startedAt, r.timezone)}</span>
                <span className="block text-xs text-slate-400">{r.exerciseNames.join(", ") || "No exercises"} · {r.setCount} sets</span>
              </span>
              <span className="flex flex-col items-end gap-1 text-xs">
                <span className="tabular-nums">{r.durationMs === null ? "—" : formatDuration(r.durationMs)}</span>
                <span className={`rounded px-1.5 py-0.5 ${BADGE[r.status]}`}>{r.status === "abandoned" ? "Abandoned" : r.status === "completed" ? "Completed" : "In progress"}</span>
                {r.status === "abandoned" && <span className="text-amber-300">Not counted</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {more && <button type="button" className="min-h-12 w-full rounded-lg bg-slate-800" onClick={() => void load(rows.length)}>Load more</button>}

      {detail && (
        <div role="dialog" aria-label="Workout details" className="fixed inset-0 z-[60] overflow-y-auto bg-slate-950 p-4 pb-24">
          <button type="button" onClick={() => setDetail(null)} className="min-h-12 rounded-lg bg-slate-800 px-4">Close</button>
          <h2 className="mt-3 text-lg font-semibold">{localDate(detail.startedAt, detail.timezone)}</h2>
          <p className="text-sm text-slate-400">
            Total {detail.durationMs === null ? "—" : formatDuration(detail.durationMs)}
            {detail.status === "abandoned" && " · Not counted"}
          </p>
          {detail.exercises.map((e) => (
            <section key={e.id} className="mt-3 rounded-xl bg-slate-900 p-3">
              <h3 className={`font-medium ${e.swappedOut ? "text-slate-400" : ""}`}>{e.label}</h3>
              <ol className="mt-1 space-y-0.5 text-sm">
                {e.sets.map((s) => <li key={s.setNumber}>{s.setNumber}. {fmtSet(s)}</li>)}
                {e.sets.length === 0 && <li className="text-slate-500">No sets logged</li>}
              </ol>
            </section>
          ))}
          <button type="button" onClick={() => void remove(detail.id)} className="mt-4 min-h-12 w-full rounded-lg bg-red-800 font-semibold">
            Delete workout
          </button>
        </div>
      )}
    </div>
  );
}
