import { addDays, weekdayOf } from "@/lib/schedule";
import { DAY_NAMES } from "./WeekStrip";

export type CalendarMark = "completed" | "abandoned" | "missed" | "scheduled" | "none";

const STYLE: Record<CalendarMark, string> = {
  completed: "bg-emerald-600 text-white",
  abandoned: "bg-amber-700 text-white",
  missed: "bg-red-900 text-red-100",
  scheduled: "bg-sky-800 text-sky-100",
  none: "text-slate-400",
};

/** Month grid (`month` = YYYY-MM). `markOf` supplies each day's marker. */
export default function HistoryCalendar({ month, markOf, abandonedOf, loading, onPrev, onNext }: {
  month: string; markOf: (date: string) => CalendarMark; abandonedOf?: (date: string) => boolean; loading?: boolean; onPrev: () => void; onNext: () => void;
}) {
  const first = `${month}-01`;
  const lead = weekdayOf(first);
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) cells.push(d);
  return (
    <section aria-label="Calendar" className="rounded-xl bg-slate-900 p-3">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={onPrev} className="min-h-12 min-w-12 rounded-lg bg-slate-800">‹</button>
        <h2 className="font-semibold">{month}</h2>
        <button type="button" aria-label="Next month" onClick={onNext} className="min-h-12 min-w-12 rounded-lg bg-slate-800">›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {DAY_NAMES.map((n) => <div key={n} className="text-slate-500">{n[0]}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={`b${i}`} />;
          const m = markOf(d);
          return (
            <div key={d} data-mark={m} aria-label={`${d}: ${m}`} data-abandoned={abandonedOf?.(d) ? "true" : undefined} aria-busy={loading || undefined} className={`flex aspect-square items-center justify-center rounded-md ${STYLE[m]}`}>
              {Number(d.slice(8))}
              {abandonedOf?.(d) && <span aria-hidden className="ml-0.5 text-[8px]">•</span>}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-slate-400">Green completed · amber abandoned (• on a missed day) · red missed · blue planned</p>
    </section>
  );
}
