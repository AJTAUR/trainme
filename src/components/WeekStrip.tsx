import { CheckIcon, CloseIcon, DumbbellIcon } from "@/components/icons";
import { addDays, weekdayOf } from "@/lib/schedule";
import type { DayState } from "@/lib/home/dayState";

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const MARK: Record<DayState, string> = { done: "Done", bonus: "Bonus", missed: "Missed", scheduled: "Planned", rest: "Rest" };
const CIRCLE: Record<DayState, string> = {
  done: "bg-success text-white",
  bonus: "bg-success/15 text-success",
  missed: "bg-danger-bg text-danger",
  scheduled: "bg-primary/10 text-primary",
  rest: "bg-chip text-muted",
};

function DayIcon({ state }: { state: DayState }) {
  if (state === "scheduled") return <DumbbellIcon size={20} />;
  if (state === "done" || state === "bonus") return <CheckIcon size={20} weight="bold" />;
  if (state === "missed") return <CloseIcon size={16} weight="bold" />;
  return null;
}

/** Sun..Sat of the week containing `today`. Today and future days are tappable (toggle via override). */
export default function WeekStrip({ today, stateOf, onToggle, busy }: {
  today: string; stateOf: (date: string) => DayState; onToggle: (date: string) => void; busy?: boolean;
}) {
  const start = addDays(today, -weekdayOf(today));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <section aria-label="This week" className="grid grid-cols-7 gap-1 px-3">
      {days.map((d) => {
        const st = stateOf(d);
        const editable = d >= today && st !== "done" && st !== "bonus";
        const isToday = d === today;
        return (
          <button
            key={d}
            type="button"
            disabled={!editable || busy}
            onClick={() => onToggle(d)}
            aria-label={`${DAY_NAMES[weekdayOf(d)]} ${d}: ${MARK[st]}${isToday ? " (today)" : ""}`}
            className="flex min-h-[84px] flex-col items-center gap-2 py-1"
          >
            <span
              aria-hidden
              className={`flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-bold ${
                isToday ? "bg-ink text-white" : "text-muted"
              }`}
            >
              {DAY_NAMES[weekdayOf(d)][0]}
            </span>
            <span aria-hidden className={`flex h-10 w-10 items-center justify-center rounded-full ${CIRCLE[st]}`}>
              <DayIcon state={st} />
            </span>
            <span aria-hidden className="text-[11px] font-medium text-muted">{d.slice(8)}</span>
          </button>
        );
      })}
    </section>
  );
}
