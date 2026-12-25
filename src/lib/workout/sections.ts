import type { SetTarget, TrackingType } from "@/db/schema";
import type { TemplateItem } from "@/lib/templates";
import { convertWeight, type Unit } from "@/lib/units";

/**
 * A workout as sections -> items -> per-set targets, and everything derived from that shape:
 * play order, minutes, equipment and display lines. Pure and client-safe (type-only imports of
 * server modules).
 */

export type { SetTarget } from "@/db/schema";

/** `sets` are the sets of ONE round; the section's `repeats` says how many rounds are played. */
export type SectionItem = {
  exerciseId: string;
  /** Exercise name, filled in by the API (ignored when a template is saved). */
  name?: string;
  trackingType: TrackingType;
  sets: SetTarget[];
  note?: string;
};
export type Section = { name: string; repeats: number; items: SectionItem[] };

export const DEFAULT_SECTION = "Workout";
export const MAX_REPEATS = 20;

/** The targets of one round: per-set ones when stored, else the item's single target repeated. */
export function setTargetsOf(item: TemplateItem): SetTarget[] {
  if (item.setsDetail?.length) return item.setsDetail.map((s) => ({ ...s }));
  const target: SetTarget = {};
  if (item.reps !== undefined) target.reps = item.reps;
  if (item.weight !== undefined) { target.weight = item.weight; target.unit = item.unit; }
  if (item.durationSec !== undefined) target.durationSec = item.durationSec;
  return Array.from({ length: item.sets }, () => ({ ...target }));
}

/**
 * A template's flat items as sections. Items without section fields (older templates, or lists
 * cached on the phone by an older version) become one section called "Workout".
 */
export function normalizeTemplate(template: { items: TemplateItem[] }): Section[] {
  const groups = new Map<number, Section>();
  for (const item of template.items) {
    const position = item.sectionPosition ?? 0;
    let section = groups.get(position);
    if (!section) {
      section = { name: item.section ?? DEFAULT_SECTION, repeats: item.sectionRepeats ?? 1, items: [] };
      groups.set(position, section);
    }
    const out: SectionItem = { exerciseId: item.exerciseId, trackingType: item.trackingType, sets: setTargetsOf(item) };
    if (item.note) out.note = item.note;
    section.items.push(out);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([, section]) => section);
}

export type StepKind = "timed" | "reps";
/** One set to perform. Indexes are 0-based; `round` and the counts are for display ("round 1 of 3"). */
export type PlayStep = {
  sectionIndex: number;
  section: string;
  /** Position inside the section. */
  itemIndex: number;
  /** Position in the whole workout (= the session exercise's position). */
  exerciseIndex: number;
  exerciseId: string;
  trackingType: TrackingType;
  round: number;
  rounds: number;
  /** This exercise's sets so far, over all rounds (= the session set's setNumber - 1), of `setCount`. */
  setIndex: number;
  setCount: number;
  /** The set within the current round, of `setsPerRound`. */
  roundSetIndex: number;
  setsPerRound: number;
  kind: StepKind;
  targets: SetTarget;
};

export function stepKind(trackingType: TrackingType, set: SetTarget): StepKind {
  return trackingType === "timed" || (set.durationSec !== undefined && set.reps === undefined) ? "timed" : "reps";
}

/**
 * Every set in the order it is performed: per section, per round, per item, per set. One round
 * plays an exercise's sets back to back; several rounds alternate the exercises (A1 B1 A2 B2).
 */
export function buildPlayQueue(sections: Section[]): PlayStep[] {
  const steps: PlayStep[] = [];
  let firstExercise = 0;
  sections.forEach((section, sectionIndex) => {
    for (let round = 1; round <= section.repeats; round++) {
      section.items.forEach((item, itemIndex) => {
        const setsPerRound = item.sets.length;
        item.sets.forEach((targets, roundSetIndex) => {
          steps.push({
            sectionIndex, section: section.name, itemIndex,
            exerciseIndex: firstExercise + itemIndex, exerciseId: item.exerciseId, trackingType: item.trackingType,
            round, rounds: section.repeats,
            setIndex: (round - 1) * setsPerRound + roundSetIndex, setCount: setsPerRound * section.repeats,
            roundSetIndex, setsPerRound,
            kind: stepKind(item.trackingType, targets), targets,
          });
        });
      });
    }
    firstExercise += section.items.length;
  });
  return steps;
}

const SECONDS_PER_REP = 3;

/** Rough length of a workout: the sets plus a rest between them, rounded up to 5 minutes (0 if empty). */
export function estimateMinutes(sections: Section[], restSec: number): number {
  const steps = buildPlayQueue(sections);
  if (!steps.length) return 0;
  const work = steps.reduce(
    (sum, s) => sum + (s.kind === "timed" ? s.targets.durationSec ?? 0 : (s.targets.reps ?? 0) * SECONDS_PER_REP), 0,
  );
  const minutes = (work + (steps.length - 1) * restSec) / 60;
  return Math.max(5, Math.ceil(minutes / 5) * 5);
}

const weightText = (weight: number, unit: Unit) => `${Number(weight.toFixed(2))} ${unit === "lb" ? "lbs" : "kg"}`;

/** "10 reps with 100 lbs", "15 reps", "0:30". `unit` converts for display (rule C, src/lib/units.ts). */
export function formatSetLine(set: SetTarget, unit?: Unit): string {
  const parts: string[] = [];
  if (set.reps !== undefined) parts.push(`${set.reps} ${set.reps === 1 ? "rep" : "reps"}`);
  if (set.durationSec !== undefined) {
    parts.push(`${Math.floor(set.durationSec / 60)}:${String(set.durationSec % 60).padStart(2, "0")}`);
  }
  const what = parts.join(" for ");
  if (!set.weight) return what;
  const from = set.unit ?? "lb";
  const to = unit ?? from;
  const load = weightText(convertWeight(set.weight, from, to), to);
  return what ? `${what} with ${load}` : load;
}

export type EquipmentId =
  | "bench" | "cables" | "dumbbells" | "machines" | "barbell" | "kettlebells" | "bands" | "balls" | "roller" | "bodyweight";
export type Equipment = { id: EquipmentId; label: string; maxWeight?: number; unit?: Unit };
/** What deriveEquipment needs to know about one exercise of the workout. */
export type EquipmentSource = {
  name: string;
  /** exercise_bank.equipment (free-exercise-db wording), null for some custom exercises. */
  equipment: string | null;
  trackingType: TrackingType;
  sets: SetTarget[];
};

/** Display order. */
const EQUIPMENT_LABELS: [EquipmentId, string][] = [
  ["bench", "Bench"], ["cables", "Cables"], ["dumbbells", "Dumbbells"], ["machines", "Machines"], ["barbell", "Barbell"],
  ["kettlebells", "Kettlebells"], ["bands", "Bands"], ["balls", "Exercise ball"], ["roller", "Foam roller"], ["bodyweight", "Bodyweight"],
];

const FROM_FIELD: Record<string, EquipmentId> = {
  cable: "cables", dumbbell: "dumbbells", machine: "machines", barbell: "barbell", "e-z curl bar": "barbell",
  kettlebells: "kettlebells", bands: "bands", "medicine ball": "balls", "exercise ball": "balls", "foam roll": "roller",
  "body only": "bodyweight",
};

const FROM_NAME: [RegExp, EquipmentId][] = [
  [/\b(machine|smith)\b/i, "machines"], [/\bcables?\b/i, "cables"], [/\b(dumbbells?|db)\b/i, "dumbbells"],
  [/\b(barbell|bb)\b/i, "barbell"], [/\b(kettlebells?|kb)\b/i, "kettlebells"], [/\bbands?\b/i, "bands"],
];

function equipmentOf(e: EquipmentSource): EquipmentId | null {
  const known = e.equipment ? FROM_FIELD[e.equipment.trim().toLowerCase()] : undefined;
  if (known) return known;
  const named = FROM_NAME.find(([re]) => re.test(e.name));
  if (named) return named[1];
  return e.sets.some((s) => s.weight) ? null : "bodyweight";
}

function needsBench(e: EquipmentSource, kind: EquipmentId | null): boolean {
  if (kind === "machines") return false;
  if (/\bbench\b/i.test(e.name)) return true;
  // "Incline ..." with free weights or cables is done on a bench; an incline push-up is not.
  return kind !== "bodyweight" && /\b(incline|decline)\b/i.test(e.name);
}

const inPounds = (weight: number, unit: Unit) => (unit === "kg" ? weight * 2.2046 : weight);

/** What to have ready for a workout, each kind once, with the heaviest dumbbell (in `unit` if given). */
export function deriveEquipment(exercises: EquipmentSource[], unit?: Unit): Equipment[] {
  const found = new Set<EquipmentId>();
  let heaviest: { weight: number; unit: Unit } | null = null;
  for (const e of exercises) {
    const kind = equipmentOf(e);
    if (kind) found.add(kind);
    if (needsBench(e, kind)) found.add("bench");
    if (kind !== "dumbbells") continue;
    for (const s of e.sets) {
      if (!s.weight) continue;
      const candidate = { weight: s.weight, unit: s.unit ?? "lb" };
      if (!heaviest || inPounds(candidate.weight, candidate.unit) > inPounds(heaviest.weight, heaviest.unit)) heaviest = candidate;
    }
  }
  return EQUIPMENT_LABELS.filter(([id]) => found.has(id)).map(([id, label]) => {
    if (id !== "dumbbells" || !heaviest) return { id, label };
    const to = unit ?? heaviest.unit;
    return { id, label, maxWeight: convertWeight(heaviest.weight, heaviest.unit, to), unit: to };
  });
}
