import type { TemplateKind, TrackingType } from "@/db/schema";
import type { Template } from "@/lib/templates";
import { TEMPLATE_LIMITS } from "@/lib/templateLimits";
import { parseWeightInput, type Unit } from "@/lib/units";
import { MAX_REPEATS } from "./sections";

/**
 * The builder's local draft: what the owner is editing before Apply. Numbers are kept as the text
 * typed ("12." must survive typing). Everything here is pure; the screen only renders it.
 */
export type DraftSet = { key: string; reps: string; weight: string; seconds: string };
export type DraftItem = {
  key: string;
  exerciseId: string;
  name: string;
  trackingType: TrackingType;
  /** The unit weights are typed in; stored as given (never silently converted). */
  unit: Unit;
  note: string;
  sets: DraftSet[];
};
export type DraftSection = { key: string; name: string; repeats: number; items: DraftItem[] };
export type Draft = { name: string; kind: TemplateKind; minutes: string; notes: string; sections: DraftSection[] };

let counter = 0;
export const draftKey = () => `d${++counter}`;

export const usesWeight = (t: TrackingType) => t === "weighted_reps" || t === "assisted";
export const usesSeconds = (t: TrackingType) => t === "timed";

export const newSet = (over: Partial<Omit<DraftSet, "key">> = {}): DraftSet => ({ key: draftKey(), reps: "", weight: "", seconds: "", ...over });

export function emptyDraft(): Draft {
  return { name: "", kind: "main", minutes: "", notes: "", sections: [{ key: draftKey(), name: "Workout", repeats: 1, items: [] }] };
}

const text = (n: number | undefined) => (n === undefined ? "" : String(n));

/** The draft of a stored workout. `defaultUnit` is for exercises that have no weight yet. */
export function fromTemplate(t: Template, defaultUnit: Unit): Draft {
  return {
    name: t.name, kind: t.kind, minutes: t.durationMins === null ? "" : String(t.durationMins), notes: t.notes ?? "",
    sections: t.sections.map((s) => ({
      key: draftKey(), name: s.name, repeats: s.repeats,
      items: s.items.map((i) => ({
        key: draftKey(), exerciseId: i.exerciseId, name: i.name ?? i.exerciseId, trackingType: i.trackingType,
        unit: i.sets.find((x) => x.unit)?.unit ?? defaultUnit, note: i.note ?? "",
        sets: i.sets.map((x) => newSet({ reps: text(x.reps), weight: text(x.weight), seconds: text(x.durationSec) })),
      })),
    })),
  };
}

const mapSection = (d: Draft, key: string, f: (s: DraftSection) => DraftSection): Draft => ({ ...d, sections: d.sections.map((s) => (s.key === key ? f(s) : s)) });
const mapItem = (d: Draft, itemKey: string, f: (i: DraftItem) => DraftItem): Draft => ({
  ...d, sections: d.sections.map((s) => ({ ...s, items: s.items.map((i) => (i.key === itemKey ? f(i) : i)) })),
});
function swapAt<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  [copy[from], copy[to]] = [copy[to], copy[from]];
  return copy;
}

// ---- sections
export function addSection(d: Draft): Draft {
  return { ...d, sections: [...d.sections, { key: draftKey(), name: `Section ${d.sections.length + 1}`, repeats: 1, items: [] }] };
}
export const renameSection = (d: Draft, key: string, name: string) => mapSection(d, key, (s) => ({ ...s, name }));
export const setRepeats = (d: Draft, key: string, repeats: number) =>
  mapSection(d, key, (s) => ({ ...s, repeats: Math.min(MAX_REPEATS, Math.max(1, Math.round(repeats) || 1)) }));
export const moveSection = (d: Draft, key: string, dir: -1 | 1): Draft => {
  const i = d.sections.findIndex((s) => s.key === key);
  return { ...d, sections: swapAt(d.sections, i, i + dir) };
};
export const removeSection = (d: Draft, key: string): Draft => ({ ...d, sections: d.sections.filter((s) => s.key !== key) });

// ---- exercises
type PickedExercise = { id: string; name: string; equipment?: string | null };

const DEFAULT_SETS = 3;
/** Three sets of 10 (bodyweight when the library says "body only", else weighted with no load typed yet). */
export function newItem(e: PickedExercise, unit: Unit): DraftItem {
  const bodyweight = e.equipment === "body only";
  return {
    key: draftKey(), exerciseId: e.id, name: e.name, trackingType: bodyweight ? "bodyweight_reps" : "weighted_reps", unit, note: "",
    sets: Array.from({ length: DEFAULT_SETS }, () => newSet({ reps: "10" })),
  };
}
export const addItem = (d: Draft, sectionKey: string, e: PickedExercise, unit: Unit) =>
  mapSection(d, sectionKey, (s) => ({ ...s, items: [...s.items, newItem(e, unit)] }));
export const removeItem = (d: Draft, itemKey: string): Draft => ({ ...d, sections: d.sections.map((s) => ({ ...s, items: s.items.filter((i) => i.key !== itemKey) })) });
export const moveItem = (d: Draft, itemKey: string, dir: -1 | 1): Draft => ({
  ...d,
  sections: d.sections.map((s) => {
    const i = s.items.findIndex((x) => x.key === itemKey);
    return i < 0 ? s : { ...s, items: swapAt(s.items, i, i + dir) };
  }),
});
/** Another exercise in the same place: sets, note and tracking type are kept. */
export const swapExercise = (d: Draft, itemKey: string, e: PickedExercise) => mapItem(d, itemKey, (i) => ({ ...i, exerciseId: e.id, name: e.name }));
export const setNote = (d: Draft, itemKey: string, note: string) => mapItem(d, itemKey, (i) => ({ ...i, note }));

/** Changes what is tracked; each set keeps the numbers that still apply and gets a sensible default for new ones. */
export function setTracking(d: Draft, itemKey: string, trackingType: TrackingType): Draft {
  return mapItem(d, itemKey, (i) => ({
    ...i, trackingType,
    sets: i.sets.map((s) => ({
      ...s,
      reps: usesSeconds(trackingType) ? s.reps : s.reps || "10",
      seconds: usesSeconds(trackingType) ? s.seconds || "30" : s.seconds,
      weight: usesWeight(trackingType) ? s.weight : "",
    })),
  }));
}

// ---- sets
export const MAX_SETS = TEMPLATE_LIMITS.setsPerItem;
export const addSet = (d: Draft, itemKey: string) =>
  mapItem(d, itemKey, (i) => {
    if (i.sets.length >= MAX_SETS) return i;
    const last = i.sets.at(-1);
    return { ...i, sets: [...i.sets, newSet(last ? { reps: last.reps, weight: last.weight, seconds: last.seconds } : { reps: "10" })] };
  });
export const duplicateSet = (d: Draft, itemKey: string, setKey: string) =>
  mapItem(d, itemKey, (i) => {
    const at = i.sets.findIndex((s) => s.key === setKey);
    if (at < 0 || i.sets.length >= MAX_SETS) return i;
    const { reps, weight, seconds } = i.sets[at];
    return { ...i, sets: [...i.sets.slice(0, at + 1), newSet({ reps, weight, seconds }), ...i.sets.slice(at + 1)] };
  });
export const removeSet = (d: Draft, itemKey: string, setKey: string) =>
  mapItem(d, itemKey, (i) => (i.sets.length <= 1 ? i : { ...i, sets: i.sets.filter((s) => s.key !== setKey) }));
export const updateSet = (d: Draft, itemKey: string, setKey: string, patch: Partial<Omit<DraftSet, "key">>) =>
  mapItem(d, itemKey, (i) => ({ ...i, sets: i.sets.map((s) => (s.key === setKey ? { ...s, ...patch } : s)) }));

// ---- validation and saving
const whole = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);

/** Messages by field: "name", "minutes", "notes", "workout", "section:<key>", "item:<key>", "set:<key>". Empty when valid. */
export function validate(d: Draft): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = d.name.trim();
  if (!name) errors.name = "Give this workout a name.";
  else if (name.length > TEMPLATE_LIMITS.name) errors.name = `Keep the name under ${TEMPLATE_LIMITS.name} characters.`;
  if (d.minutes.trim()) {
    const m = whole(d.minutes);
    if (m === null || m < 1 || m > TEMPLATE_LIMITS.minutes) errors.minutes = `Minutes: a whole number from 1 to ${TEMPLATE_LIMITS.minutes}, or leave empty.`;
  }
  if (d.notes.length > TEMPLATE_LIMITS.notes) errors.notes = "Notes are too long.";
  const exercises = d.sections.reduce((n, s) => n + s.items.length, 0);
  if (exercises === 0) errors.workout = "Add at least one exercise.";
  if (exercises > TEMPLATE_LIMITS.items) errors.workout = `At most ${TEMPLATE_LIMITS.items} exercises.`;
  if (d.sections.length > TEMPLATE_LIMITS.sections) errors.workout = `At most ${TEMPLATE_LIMITS.sections} sections.`;
  let total = 0;
  for (const s of d.sections) {
    if (!s.name.trim()) errors[`section:${s.key}`] = "Give this section a name.";
    else if (s.name.trim().length > TEMPLATE_LIMITS.sectionName) errors[`section:${s.key}`] = `Keep the name under ${TEMPLATE_LIMITS.sectionName} characters.`;
    else if (s.items.length === 0 && exercises > 0) errors[`section:${s.key}`] = "Add an exercise or delete this section.";
    for (const i of s.items) {
      total += i.sets.length * s.repeats;
      if (i.note.length > TEMPLATE_LIMITS.note) errors[`item:${i.key}`] = `Keep the note under ${TEMPLATE_LIMITS.note} characters.`;
      for (const [n, set] of i.sets.entries()) {
        const at = `Set ${n + 1}`;
        if (usesSeconds(i.trackingType)) {
          const sec = whole(set.seconds);
          if (sec === null || sec < 1 || sec > 7200) errors[`set:${set.key}`] = `${at}: seconds, 1 to 7200.`;
          continue;
        }
        const reps = whole(set.reps);
        if (reps === null || reps < 1 || reps > 200) errors[`set:${set.key}`] = `${at}: reps, 1 to 200.`;
        else if (set.weight.trim()) {
          const w = parseWeightInput(set.weight);
          if (w === null || w > 99999) errors[`set:${set.key}`] = `${at}: weight must be a number, 0 or more.`;
        }
      }
    }
  }
  if (total > TEMPLATE_LIMITS.totalSets && !errors.workout) errors.workout = "Too many sets in total. Lower the repeats or sets.";
  return errors;
}

/** The body of POST/PUT /api/templates. Call only for a valid draft. */
export function toPayload(d: Draft) {
  return {
    name: d.name.trim(),
    kind: d.kind,
    durationMins: d.minutes.trim() ? Number(d.minutes.trim()) : null,
    notes: d.notes.trim() || null,
    sections: d.sections.map((s) => ({
      name: s.name.trim(), repeats: s.repeats,
      items: s.items.map((i) => ({
        exerciseId: i.exerciseId, trackingType: i.trackingType,
        ...(i.note.trim() && { note: i.note.trim() }),
        sets: i.sets.map((x) => {
          const out: { reps?: number; weight?: number; unit?: Unit; durationSec?: number } = {};
          if (x.reps.trim() && !usesSeconds(i.trackingType)) out.reps = Number(x.reps.trim());
          const w = usesWeight(i.trackingType) && x.weight.trim() ? parseWeightInput(x.weight) : null;
          if (w) { out.weight = w; out.unit = i.unit; }
          if (x.seconds.trim()) out.durationSec = Number(x.seconds.trim());
          return out;
        }),
      })),
    })),
  };
}

/** Same for drafts with the same content (ignores internal keys): used for "unsaved changes". */
export const signature = (d: Draft) => JSON.stringify({
  ...d, sections: d.sections.map((s) => ({ name: s.name, repeats: s.repeats, items: s.items.map((i) => ({ ...i, key: 0, sets: i.sets.map((x) => [x.reps, x.weight, x.seconds]) })) })),
});
