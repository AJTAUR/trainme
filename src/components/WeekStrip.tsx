"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, DumbbellIcon } from "@/components/icons";
import { weekdayOf } from "@/lib/schedule";
import type { DayState } from "@/lib/home/dayState";
import { addWeeks, weekDays, weekRangeLabel } from "@/lib/home/week";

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

type Props = {
  today: string;
  /** Sunday of the visible week. */
  weekStart: string;
  onWeekChange: (weekStart: string) => void;
  selected: string;
  onSelect: (date: string) => void;
  stateOf: (date: string) => DayState;
  /** True while a date's data (older sessions) is still being fetched. */
  pending?: (date: string) => boolean;
  /** Sunday of the current week; the "Today" chip shows when `weekStart` differs. */
  currentWeekStart: string;
  onJumpToToday: () => void;
};

const SETTLE_MS = 120;

/**
 * One week at a time (Sun..Sat). Three snap panels (previous, visible, next) swipe horizontally;
 * once the scroll settles the window re-centres on the new week, so any week is reachable.
 */
export default function WeekStrip({ today, weekStart, onWeekChange, selected, onSelect, stateOf, pending, currentWeekStart, onJumpToToday }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const inflight = useRef(0); // weeks a chevron-triggered smooth scroll is still travelling
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ weekStart, onWeekChange });
  useLayoutEffect(() => { latest.current = { weekStart, onWeekChange }; });

  const recenter = useCallback(() => {
    const el = scroller.current;
    if (el && el.clientWidth > 0 && Math.abs(el.scrollLeft - el.clientWidth) > 1) el.scrollTo({ left: el.clientWidth, behavior: "instant" });
  }, []);
  // The visible week is always the middle panel; reposition (instantly) whenever the window changes.
  useLayoutEffect(recenter, [weekStart, recenter]);

  const settle = useCallback(() => {
    const el = scroller.current;
    if (!el || el.clientWidth === 0) return;
    inflight.current = 0;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx === 1) recenter();
    else latest.current.onWeekChange(addWeeks(latest.current.weekStart, idx - 1));
  }, [recenter]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(settle, SETTLE_MS);
    };
    const onEnd = () => { if (timer.current) clearTimeout(timer.current); settle(); };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", onEnd);
    window.addEventListener("resize", recenter);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", onEnd);
      window.removeEventListener("resize", recenter);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [settle, recenter]);

  const step = (dir: -1 | 1) => {
    const el = scroller.current;
    const total = inflight.current + dir; // rapid taps accumulate instead of being swallowed
    if (el && typeof el.scrollTo === "function" && el.clientWidth > 0 && Math.abs(total) <= 1) {
      const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      inflight.current = total;
      el.scrollTo({ left: el.clientWidth * (1 + total), behavior: reduce ? "auto" : "smooth" });
    } else {
      inflight.current = 0;
      onWeekChange(addWeeks(weekStart, total));
    }
  };

  const panels = [-1, 0, 1].map((o) => addWeeks(weekStart, o));
  const chevron = "flex h-11 w-11 items-center justify-center rounded-full text-ink active:bg-chip";

  return (
    <section aria-label="Week">
      <div className="flex items-center justify-between px-2">
        <button type="button" onClick={() => step(-1)} aria-label="Previous week" className={chevron}><ChevronLeftIcon size={22} weight="bold" /></button>
        <div className="flex items-center gap-2">
          <p aria-live="polite" className="text-[15px] font-semibold tabular-nums">{weekRangeLabel(weekStart)}</p>
          {weekStart !== currentWeekStart && (
            <button type="button" onClick={onJumpToToday} className="min-h-8 rounded-full bg-ink px-3 text-[13px] font-semibold text-white">
              Today
            </button>
          )}
        </div>
        <button type="button" onClick={() => step(1)} aria-label="Next week" className={chevron}><ChevronRightIcon size={22} weight="bold" /></button>
      </div>
      <div ref={scroller} className="week-scroller flex px-0">
        {panels.map((start, i) => {
          const visible = i === 1;
          return (
            <div
              key={start}
              role="group"
              aria-label={`Week of ${weekRangeLabel(start)}`}
              aria-hidden={visible ? undefined : true}
              inert={!visible}
              className="grid w-full shrink-0 grid-cols-7 gap-1 px-3"
              style={{ scrollSnapAlign: "start", scrollSnapStop: "always" }}
            >
              {weekDays(start).map((d) => {
                const st = stateOf(d);
                const isToday = d === today;
                const isSel = d === selected;
                const loading = pending?.(d) ?? false;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onSelect(d)}
                    aria-pressed={isSel}
                    aria-current={isToday ? "date" : undefined}
                    aria-label={`${DAY_NAMES[weekdayOf(d)]} ${d}: ${loading ? "Loading" : MARK[st]}${isToday ? " (today)" : ""}`}
                    className="flex min-h-[84px] flex-col items-center gap-2 py-1"
                  >
                    <span
                      aria-hidden
                      className={`flex h-8 w-8 items-center justify-center rounded-full text-[13px] font-bold ${
                        isSel ? "bg-ink text-white" : isToday ? "text-ink ring-2 ring-ink/15" : "text-muted"
                      }`}
                    >
                      {DAY_NAMES[weekdayOf(d)][0]}
                    </span>
                    <span aria-hidden className={`flex h-10 w-10 items-center justify-center rounded-full ${loading ? "bg-chip/60" : CIRCLE[st]}`}>
                      {!loading && <DayIcon state={st} />}
                    </span>
                    <span aria-hidden className={`text-[11px] font-medium ${isSel ? "text-ink" : "text-muted"}`}>{d.slice(8)}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
