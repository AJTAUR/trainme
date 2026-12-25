"use client";

import { useEffect, useMemo, useRef } from "react";
import { ExerciseMedia } from "@/components/ExerciseMedia";
import { CheckIcon, CloseIcon, RepeatIcon, SkipForwardIcon } from "@/components/icons";
import Modal from "@/components/ui/Modal";
import type { Unit } from "@/lib/units";
import type { ActiveWorkout } from "@/lib/sync/types";
import { mediaOf, rowForStep, stepStatus, type SetStatus } from "@/lib/workout/playSession";
import { formatSetLine, type PlayStep } from "@/lib/workout/sections";
import { TargetLine } from "./TargetLine";

type Instance = { key: string; steps: number[]; section: string; sectionIndex: number; round: number; rounds: number };

/** Steps that belong together: the sets one exercise does in one round of its section, in play order. */
export function instancesOf(queue: PlayStep[]): Instance[] {
  const out: Instance[] = [];
  queue.forEach((s, i) => {
    const key = `${s.sectionIndex}/${s.round}/${s.itemIndex}`;
    const last = out[out.length - 1];
    if (last && last.key === key) last.steps.push(i);
    else out.push({ key, steps: [i], section: s.section, sectionIndex: s.sectionIndex, round: s.round, rounds: s.rounds });
  });
  return out;
}

const chip = (status: SetStatus, current: boolean) =>
  `flex h-11 w-11 items-center justify-center rounded-full text-[15px] font-bold ${
    current ? "bg-primary text-primary-ink" : status === "done" ? "bg-success/15 text-success" : status === "skipped" ? "bg-chip text-muted line-through" : "bg-chip text-ink"}`;

/** Every set in the order it will be played, under grey section headers; tap to jump anywhere. */
export function OutlineSheet({ workout, queue, current, unit, onJump, onEdit, onClose }: {
  workout: ActiveWorkout; queue: PlayStep[]; current: number; unit: Unit;
  onJump: (index: number) => void; onEdit: (position: number) => void; onClose: () => void;
}) {
  const groups = useMemo(() => instancesOf(queue), [queue]);
  const currentRef = useRef<HTMLLIElement>(null);
  useEffect(() => { currentRef.current?.scrollIntoView?.({ block: "center" }); }, []);
  return (
    <Modal title="Outline" variant="sheet" onClose={onClose} hideTitle>
      <div className="flex items-center justify-between px-5 pt-5">
        <h2 aria-hidden className="text-[22px] font-bold">Outline</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center rounded-full bg-chip"><CloseIcon size={20} /></button>
      </div>
      <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-5 pt-2" data-testid="outline-list">
        {groups.map((g, gi) => {
          const first = queue[g.steps[0]];
          const row = rowForStep(workout, first)!;
          const prev = groups[gi - 1];
          const showHeader = !prev || prev.sectionIndex !== g.sectionIndex || prev.round !== g.round;
          const isCurrent = g.steps.includes(current);
          const statuses = g.steps.map((i) => stepStatus(workout, queue[i]));
          const allDone = statuses.every((s) => s === "done");
          const target = formatSetLine(first.targets, unit);
          const jumpTo = g.steps.find((i) => stepStatus(workout, queue[i]) === "pending") ?? g.steps[0];
          return (
            <li key={g.steps[0]} ref={isCurrent ? currentRef : undefined}>
              {showHeader && (
                <div className="mb-1 mt-3 flex items-center gap-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-muted">
                  <span>{g.section}</span>
                  {g.rounds > 1 && <span className="flex items-center gap-1 rounded-full bg-chip px-2 py-0.5 normal-case"><RepeatIcon size={14} weight="bold" aria-hidden /><span className="tabular-nums">{g.round}/{g.rounds}</span></span>}
                </div>
              )}
              <div className={`rounded-card p-2 ${isCurrent ? "bg-accent/10 ring-2 ring-accent" : "bg-surface"} shadow-soft`} data-current={isCurrent || undefined}>
                <div className="flex items-center gap-3">
                  <button
                    type="button" onClick={() => { onJump(jumpTo); onClose(); }}
                    aria-label={`${row.snapshot.name}, ${target}${isCurrent ? ", current" : ""}${allDone ? ", done" : ""}`}
                    aria-current={isCurrent ? "step" : undefined}
                    className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-field text-left"
                  >
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-field"><ExerciseMedia exercise={mediaOf(row)} className="h-full w-full" /></div>
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-[17px] font-bold ${isCurrent ? "text-primary" : ""}`}>{row.snapshot.name}</p>
                      <TargetLine line={g.steps.length > 1 ? `${g.steps.length} sets, ${target}` : target} className="truncate text-[14px] text-muted" />
                    </div>
                    {allDone && <CheckIcon size={22} weight="bold" className="shrink-0 text-success" aria-hidden />}
                    {!allDone && statuses.every((s) => s === "skipped") && <SkipForwardIcon size={20} className="shrink-0 text-muted" aria-hidden />}
                  </button>
                  <button type="button" onClick={() => onEdit(first.exerciseIndex)} aria-label={`Edit ${row.snapshot.name}`} className="min-h-11 shrink-0 rounded-full bg-chip px-4 text-[15px] font-semibold active:bg-line">Edit</button>
                </div>
                {g.steps.length > 1 && (
                  <div className="mt-1 flex flex-wrap gap-2 px-1 pb-1" role="group" aria-label={`${row.snapshot.name} sets`}>
                    {g.steps.map((i, n) => (
                      <button
                        key={i} type="button" onClick={() => { onJump(i); onClose(); }}
                        aria-label={`Set ${n + 1}, ${stepStatus(workout, queue[i])}${i === current ? ", current" : ""}`}
                        className={chip(stepStatus(workout, queue[i]), i === current)}
                      >
                        {stepStatus(workout, queue[i]) === "done" ? <CheckIcon size={18} weight="bold" /> : n + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
