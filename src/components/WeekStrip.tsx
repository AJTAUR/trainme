import { addDays, weekdayOf } from "@/lib/schedule";
import type { DayState } from "@/lib/home/dayState";

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const STYLE: Record<DayState, string> = {
  done: "bg-emerald-600 text-white",
  bonus: "bg-emerald-900 text-emerald-100",
  missed: "bg-red-900 text-red-100",
  scheduled: "bg-sky-700 text-white",
  rest: "bg-slate-800 text-slate-400",
};
const MARK: Record<DayState, string> = { done: "Done", bonus: "Bonus", missed: "Missed", scheduled: "Planned", rest: "Rest" };

/** Sun..Sat of the week containing `today`. Today and future days are tappable (toggle via override). */
export default function WeekStrip({ today, stateOf, onToggle, busy }: {
  today: string; stateOf: (date: string) => DayState; onToggle: (date: string) => void; busy?: boolean;
}) {
  const start = addDays(today, -weekdayOf(today));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <section aria-label="This week" className="grid grid-cols-7 gap-1">
      {days.map((d) => {
        const st = stateOf(d);
        const editable = d >= today && st !== "done" && st !== "bonus";
        return (
          <button
            key={d}
            type="button"
            disabled={!editable || busy}
            onClick={() => onToggle(d)}
            aria-label={`${DAY_NAMES[weekdayOf(d)]} ${d}: ${MARK[st]}${d === today ? " (today)" : ""}`}
            className={`flex min-h-14 flex-col items-center justify-center rounded-lg text-xs ${STYLE[st]} ${d === today ? "ring-2 ring-white" : ""}`}
          >
            <span className="font-medium">{DAY_NAMES[weekdayOf(d)]}</span>
            <span aria-hidden>{d.slice(8)}</span>
            <span className="text-[10px] opacity-80">{MARK[st]}</span>
          </button>
        );
      })}
    </section>
  );
}
