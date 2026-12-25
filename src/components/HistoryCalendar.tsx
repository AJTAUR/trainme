import { addDays, weekdayOf } from "@/lib/schedule";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";
import { DAY_NAMES } from "./WeekStrip";

export type CalendarMark = "completed" | "abandoned" | "missed" | "scheduled" | "none";

const STYLE: Record<CalendarMark, string> = {
  completed: "bg-success font-semibold text-white",
  abandoned: "bg-rest text-warn",
  missed: "bg-danger-bg text-danger",
  scheduled: "bg-primary/10 font-semibold text-primary",
  none: "text-ink",
};

const monthTitle = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** Month grid (`month` = YYYY-MM). `markOf` supplies each day's marker. */
export default function HistoryCalendar({ month, markOf, abandonedOf, loading, onPrev, onNext }: {
  month: string; markOf: (date: string) => CalendarMark; abandonedOf?: (date: string) => boolean; loading?: boolean; onPrev: () => void; onNext: () => void;
}) {
  const first = `${month}-01`;
  const lead = weekdayOf(first);
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) cells.push(d);
  return (
    <section aria-label="Calendar" className="rounded-card bg-surface p-4 shadow-soft">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Previous month" onClick={onPrev} className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-chip"><ChevronLeftIcon size={20} /></button>
        <h2 className="text-[17px] font-semibold">{monthTitle(month)}</h2>
        <button type="button" aria-label="Next month" onClick={onNext} className="flex min-h-11 min-w-11 items-center justify-center rounded-full bg-chip"><ChevronRightIcon size={20} /></button>
      </div>
      <div className="grid grid-cols-7 gap-1.5 text-center text-sm">
        {DAY_NAMES.map((n) => <div key={n} className="text-muted font-semibold">{n[0]}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={`b${i}`} />;
          const m = markOf(d);
          return (
            <div key={d} data-mark={m} aria-label={`${d}: ${m}`} data-abandoned={abandonedOf?.(d) ? "true" : undefined} aria-busy={loading || undefined} className={`flex aspect-square items-center justify-center rounded-field ${STYLE[m]}`}>
              {Number(d.slice(8))}
              {abandonedOf?.(d) && <span aria-hidden className="ml-0.5 text-[8px]">•</span>}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] text-muted">Green completed · orange abandoned (• on a missed day) · red missed · teal planned</p>
    </section>
  );
}
