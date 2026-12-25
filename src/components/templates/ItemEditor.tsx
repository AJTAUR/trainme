"use client";

import { ExerciseMedia } from "@/components/ExerciseMedia";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, MinusIcon, NoteIcon, PlusIcon, SwapIcon, TrashIcon } from "@/components/icons";
import type { ExerciseSummary } from "@/lib/exerciseSearch";
import { MAX_SETS, usesSeconds, usesWeight, type DraftItem, type DraftSet } from "@/lib/workout/draft";

const TYPES = [
  { value: "weighted_reps", label: "Weighted" },
  { value: "bodyweight_reps", label: "Bodyweight" },
  { value: "timed", label: "Timed" },
] as const;

const icon = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink active:bg-chip disabled:opacity-30";
const foot = "flex min-h-11 items-center justify-center gap-1.5 rounded-field text-[14px] font-semibold active:bg-chip disabled:opacity-30";
const input = "h-11 w-full min-w-0 rounded-field border border-line bg-canvas px-2 text-center text-base tabular-nums";

export type ItemActions = {
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
  onSwap: () => void;
  onTracking: (t: DraftItem["trackingType"]) => void;
  onNote: (note: string) => void;
  onAddSet: () => void;
  onDuplicateSet: (setKey: string) => void;
  onRemoveSet: (setKey: string) => void;
  onSet: (setKey: string, patch: Partial<Omit<DraftSet, "key">>) => void;
};

export default function ItemEditor({ item, summary, first, last, errors, actions: a }: {
  item: DraftItem; summary?: ExerciseSummary; first: boolean; last: boolean; errors: Record<string, string>; actions: ItemActions;
}) {
  const weighted = usesWeight(item.trackingType);
  const timed = usesSeconds(item.trackingType);
  const itemError = errors[`item:${item.key}`];
  return (
    <li className="space-y-3 p-3" aria-label={item.name}>
      <div className="flex items-center gap-2">
        <ExerciseMedia exercise={summary ?? { name: item.name, primaryMuscles: [], imageUrls: [], mediaUrl: null }} className="h-12 w-12 shrink-0" />
        <p className="min-w-0 flex-1 text-[16px] font-semibold leading-5">{item.name}</p>
        <button type="button" aria-label={`Swap ${item.name}`} title="Swap exercise" className={icon} onClick={a.onSwap}><SwapIcon size={22} /></button>
      </div>
      <div role="group" aria-label={`Type of ${item.name}`} className="grid grid-cols-3 gap-1 rounded-field bg-chip p-1">
        {TYPES.map((t) => (
          <button
            key={t.value} type="button" aria-pressed={item.trackingType === t.value}
            onClick={() => item.trackingType !== t.value && a.onTracking(t.value)}
            className={`min-h-11 rounded-[10px] text-[14px] font-semibold ${item.trackingType === t.value ? "bg-primary text-primary-ink shadow-soft" : "text-ink"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div>
        <div className="grid items-end gap-2 px-1 pb-1 text-[12px] font-semibold uppercase tracking-wide text-muted" style={{ gridTemplateColumns: "28px 1fr 1fr 44px 44px" }}>
          <span /><span className="text-center">{timed ? "Seconds" : "Reps"}</span><span className="text-center">{weighted ? `Weight (${item.unit})` : ""}</span><span /><span />
        </div>
        <ul className="space-y-1.5">
          {item.sets.map((s, n) => {
            const err = errors[`set:${s.key}`];
            return (
              <li key={s.key}>
                <div className="grid items-center gap-2" style={{ gridTemplateColumns: "28px 1fr 1fr 44px 44px" }}>
                  <span className="text-center text-[14px] font-semibold text-muted">{n + 1}</span>
                  {timed ? (
                    <input aria-label={`Set ${n + 1} seconds`} aria-invalid={!!err} inputMode="numeric" value={s.seconds} onChange={(e) => a.onSet(s.key, { seconds: e.target.value })} onFocus={(e) => e.currentTarget.select()} className={input} />
                  ) : (
                    <input aria-label={`Set ${n + 1} reps`} aria-invalid={!!err} inputMode="numeric" value={s.reps} onChange={(e) => a.onSet(s.key, { reps: e.target.value })} onFocus={(e) => e.currentTarget.select()} className={input} />
                  )}
                  {weighted ? (
                    <input aria-label={`Set ${n + 1} weight (${item.unit})`} inputMode="decimal" placeholder="0" value={s.weight} onChange={(e) => a.onSet(s.key, { weight: e.target.value })} onFocus={(e) => e.currentTarget.select()} className={input} />
                  ) : <span />}
                  <button type="button" aria-label={`Duplicate set ${n + 1}`} disabled={item.sets.length >= MAX_SETS} className={icon} onClick={() => a.onDuplicateSet(s.key)}><CopyIcon size={20} /></button>
                  <button type="button" aria-label={`Remove set ${n + 1}`} disabled={item.sets.length <= 1} className={icon} onClick={() => a.onRemoveSet(s.key)}><MinusIcon size={20} /></button>
                </div>
                {err && <p role="alert" className="px-1 pt-1 text-[13px] text-danger">{err}</p>}
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={a.onAddSet} disabled={item.sets.length >= MAX_SETS} className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-field bg-chip text-[15px] font-semibold disabled:opacity-40">
          <PlusIcon size={16} weight="bold" /> Add set
        </button>
      </div>

      <label className="flex items-center gap-2 rounded-field bg-chip px-3">
        <NoteIcon size={18} className="shrink-0 text-muted" />
        <input aria-label={`Note for ${item.name}`} value={item.note} onChange={(e) => a.onNote(e.target.value)} placeholder="Add a note" maxLength={500} className="min-h-11 w-full bg-transparent text-base placeholder:text-muted" />
      </label>
      {itemError && <p role="alert" className="text-[13px] text-danger">{itemError}</p>}
      <div className="grid grid-cols-3 gap-1 border-t border-line pt-2">
        <button type="button" aria-label={`Move ${item.name} up`} disabled={first} className={foot} onClick={() => a.onMove(-1)}><ArrowUpIcon size={18} /> Up</button>
        <button type="button" aria-label={`Move ${item.name} down`} disabled={last} className={foot} onClick={() => a.onMove(1)}><ArrowDownIcon size={18} /> Down</button>
        <button type="button" aria-label={`Remove ${item.name}`} className={`${foot} text-danger`} onClick={a.onRemove}><TrashIcon size={18} /> Remove</button>
      </div>
    </li>
  );
}
