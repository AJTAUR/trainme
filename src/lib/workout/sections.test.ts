import { describe, expect, it } from "vitest";
import {
  buildPlayQueue, deriveEquipment, estimateMinutes, formatSetLine, normalizeTemplate,
  type EquipmentSource, type Section,
} from "./sections";

const reps = (n: number, weight?: number) => (weight === undefined ? { reps: n } : { reps: n, weight, unit: "lb" as const });
const item = (exerciseId: string, sets: Section["items"][number]["sets"], trackingType: Section["items"][number]["trackingType"] = "weighted_reps") =>
  ({ exerciseId, trackingType, sets });

/** Invented workout with the shapes the app must play: warm-up, straight sets, superset, circuit. */
const FULL: Section[] = [
  { name: "Warm-up", repeats: 1, items: [item("march", [{ durationSec: 60 }], "timed"), item("twist", [{ durationSec: 30 }], "timed")] },
  { name: "Machines A", repeats: 1, items: [
    item("press", [reps(12, 50), reps(10, 60), reps(8, 70)]), item("row", [reps(12, 40), reps(12, 40), reps(12, 40)]),
  ] },
  { name: "Superset", repeats: 3, items: [item("curl", [reps(10, 20)]), item("dip", [reps(15)], "bodyweight_reps")] },
  { name: "Core", repeats: 2, items: [
    item("plank", [{ durationSec: 45 }], "timed"), item("crunch", [reps(20)], "bodyweight_reps"),
    item("bird", [reps(10)], "bodyweight_reps"), item("hollow", [{ durationSec: 20 }], "timed"),
  ] },
];

describe("normalizeTemplate", () => {
  it("legacy flat items become one section called Workout, with one target per set", () => {
    expect(normalizeTemplate({ items: [
      { exerciseId: "press", trackingType: "weighted_reps", sets: 2, reps: 8, weight: 50, unit: "kg" },
      { exerciseId: "plank", trackingType: "timed", sets: 1, durationSec: 30, unit: "lb" },
    ] })).toEqual([{ name: "Workout", repeats: 1, items: [
      { exerciseId: "press", trackingType: "weighted_reps", sets: [{ reps: 8, weight: 50, unit: "kg" }, { reps: 8, weight: 50, unit: "kg" }] },
      { exerciseId: "plank", trackingType: "timed", sets: [{ durationSec: 30 }] },
    ] }]);
  });

  it("groups by section position (two sections may share a name) and prefers per-set targets", () => {
    const base = { trackingType: "bodyweight_reps" as const, sets: 1, reps: 5, unit: "lb" as const };
    const out = normalizeTemplate({ items: [
      { ...base, exerciseId: "c", section: "Superset", sectionPosition: 1, sectionRepeats: 3 },
      { ...base, exerciseId: "a", section: "Superset", sectionPosition: 0, sectionRepeats: 2, note: "slow" },
      { ...base, exerciseId: "b", section: "Superset", sectionPosition: 0, sectionRepeats: 2, sets: 2, setsDetail: [{ reps: 9 }, { reps: 7 }] },
    ] });
    expect(out.map((s) => [s.name, s.repeats, s.items.map((i) => i.exerciseId)])).toEqual([["Superset", 2, ["a", "b"]], ["Superset", 3, ["c"]]]);
    expect(out[0].items[0].note).toBe("slow");
    expect(out[0].items[1].sets).toEqual([{ reps: 9 }, { reps: 7 }]);
  });

  it("no items: no sections", () => expect(normalizeTemplate({ items: [] })).toEqual([]));
});

describe("buildPlayQueue", () => {
  const order = (s: Section[]) => buildPlayQueue(s).map((x) => `${x.exerciseId}${x.setIndex + 1}`);

  it("repeats 1 plays all sets of an exercise consecutively", () => {
    expect(order([FULL[1]])).toEqual(["press1", "press2", "press3", "row1", "row2", "row3"]);
  });
  it("a superset alternates its exercises every round", () => {
    expect(order([FULL[2]])).toEqual(["curl1", "dip1", "curl2", "dip2", "curl3", "dip3"]);
  });
  it("several sets per round stay together inside the round", () => {
    const q = buildPlayQueue([{ name: "S", repeats: 2, items: [item("a", [reps(5, 10), reps(4, 20)]), item("b", [reps(9)])] }]);
    expect(q.map((x) => `${x.exerciseId}${x.setIndex + 1} r${x.round}/${x.rounds} s${x.roundSetIndex + 1}/${x.setsPerRound}`)).toEqual([
      "a1 r1/2 s1/2", "a2 r1/2 s2/2", "b1 r1/2 s1/1", "a3 r2/2 s1/2", "a4 r2/2 s2/2", "b2 r2/2 s1/1",
    ]);
    expect(q.map((x) => x.targets.reps)).toEqual([5, 4, 9, 5, 4, 9]);
    expect(q[0].setCount).toBe(4);
  });

  it("the full workout: 2 + 6 + 6 + 8 steps, in order, each with its section and exercise position", () => {
    const q = buildPlayQueue(FULL);
    expect(q.map((x) => x.exerciseId).join(" ")).toBe(
      "march twist press press press row row row curl dip curl dip curl dip plank crunch bird hollow plank crunch bird hollow",
    );
    expect(q).toHaveLength(22);
    expect(q[0]).toEqual({
      sectionIndex: 0, section: "Warm-up", itemIndex: 0, exerciseIndex: 0, exerciseId: "march", trackingType: "timed",
      round: 1, rounds: 1, setIndex: 0, setCount: 1, roundSetIndex: 0, setsPerRound: 1, kind: "timed", targets: { durationSec: 60 },
    });
    expect(q[4]).toMatchObject({ section: "Machines A", exerciseIndex: 2, setIndex: 2, setCount: 3, kind: "reps", targets: reps(8, 70) });
    expect(q[13]).toMatchObject({ section: "Superset", exerciseIndex: 5, itemIndex: 1, round: 3, rounds: 3, setIndex: 2, setCount: 3 });
    expect(q[21]).toMatchObject({ section: "Core", sectionIndex: 3, exerciseIndex: 9, itemIndex: 3, round: 2, setIndex: 1, setCount: 2, kind: "timed" });
  });

  it("the same exercise twice keeps two separate set counters", () => {
    const q = buildPlayQueue([{ name: "S", repeats: 1, items: [item("a", [reps(5)]), item("a", [reps(6)])] }]);
    expect(q.map((x) => [x.exerciseIndex, x.setIndex, x.setCount])).toEqual([[0, 0, 1], [1, 0, 1]]);
  });
  it("a seconds-only set inside a reps exercise is timed; reps with seconds stay reps", () => {
    const q = buildPlayQueue([{ name: "S", repeats: 1, items: [item("a", [reps(5), { durationSec: 20 }, { reps: 5, durationSec: 20 }])] }]);
    expect(q.map((x) => x.kind)).toEqual(["reps", "timed", "reps"]);
  });
  it("nothing to play: empty queue", () => {
    expect(buildPlayQueue([])).toEqual([]);
    expect(buildPlayQueue([{ name: "S", repeats: 3, items: [] }])).toEqual([]);
  });
});

describe("estimateMinutes", () => {
  it("adds work and the rests between steps, rounded up to 5 minutes", () => {
    // 3 x 10 reps x 3 s + 2 rests x 60 s = 210 s
    expect(estimateMinutes([{ name: "S", repeats: 1, items: [item("a", [reps(10), reps(10), reps(10)])] }], 60)).toBe(5);
    // full: timed 90 + 2*65, reps (30+36+30+45+60)*3, 21 rests x 60 = 2083 s = 34.7 min
    expect(estimateMinutes(FULL, 60)).toBe(35);
    expect(estimateMinutes(FULL, 0)).toBe(15);
  });
  it("counts rounds, and is 0 for an empty workout", () => {
    const one: Section = { name: "S", repeats: 1, items: [item("a", [{ durationSec: 300 }], "timed")] };
    expect(estimateMinutes([one], 0)).toBe(5);
    expect(estimateMinutes([{ ...one, repeats: 4 }], 0)).toBe(20);
    expect(estimateMinutes([], 60)).toBe(0);
  });
});

describe("formatSetLine", () => {
  it.each([
    [{ reps: 10, weight: 100, unit: "lb" as const }, undefined, "10 reps with 100 lbs"],
    [{ reps: 15 }, undefined, "15 reps"],
    [{ reps: 1 }, undefined, "1 rep"],
    [{ reps: 8, weight: 0, unit: "lb" as const }, undefined, "8 reps"],
    [{ durationSec: 30 }, undefined, "0:30"],
    [{ durationSec: 95 }, undefined, "1:35"],
    [{ durationSec: 45, weight: 25, unit: "lb" as const }, undefined, "0:45 with 25 lbs"],
    [{ reps: 6, weight: 22.5, unit: "kg" as const }, undefined, "6 reps with 22.5 kg"],
    // rule C: 135 lb -> 60 kg, 20 kg -> 45 lb
    [{ reps: 5, weight: 135, unit: "lb" as const }, "kg" as const, "5 reps with 60 kg"],
    [{ reps: 5, weight: 20, unit: "kg" as const }, "lb" as const, "5 reps with 45 lbs"],
    [{}, undefined, ""],
  ])("%j in %s -> %s", (set, unit, text) => expect(formatSetLine(set, unit)).toBe(text));
});

describe("deriveEquipment", () => {
  const src = (name: string, equipment: string | null, weight?: number, unit: "lb" | "kg" = "lb", over: Partial<EquipmentSource> = {}): EquipmentSource => ({
    name, equipment, trackingType: "weighted_reps", sets: [weight === undefined ? { reps: 10 } : { reps: 10, weight, unit }], ...over,
  });
  const ids = (l: EquipmentSource[]) => deriveEquipment(l).map((e) => e.id);

  it("lists each kind once, in a fixed order, with the heaviest dumbbell", () => {
    expect(deriveEquipment([
      src("Test Push", "body only"), src("Test Barbell Lift", "barbell", 135), src("Test Leg Unit", "machine", 90),
      src("Test Dumbbell Raise", "dumbbell", 15), src("Test Dumbbell Bench Press", "dumbbell", 40), src("Test Cable Pull", "cable", 60),
    ])).toEqual([
      { id: "bench", label: "Bench" }, { id: "cables", label: "Cables" },
      { id: "dumbbells", label: "Dumbbells", maxWeight: 40, unit: "lb" },
      { id: "machines", label: "Machines" }, { id: "barbell", label: "Barbell" }, { id: "bodyweight", label: "Bodyweight" },
    ]);
  });
  it("compares mixed units by real weight and shows the owner's unit", () => {
    const l = [src("A", "dumbbell", 40, "lb"), src("B", "dumbbell", 20, "kg")];
    expect(deriveEquipment(l)[0]).toMatchObject({ maxWeight: 20, unit: "kg" });
    expect(deriveEquipment(l, "lb")[0]).toMatchObject({ maxWeight: 45, unit: "lb" });
  });
  it("dumbbells without weights have no maximum", () => {
    expect(deriveEquipment([src("A", "dumbbell")])).toEqual([{ id: "dumbbells", label: "Dumbbells" }]);
  });
  it("bench: from the name, but not for bench machines or incline push-ups", () => {
    expect(ids([src("Incline Dumbbell Fly", "dumbbell")])).toEqual(["bench", "dumbbells"]);
    expect(ids([src("Bench Dips", "body only")])).toEqual(["bench", "bodyweight"]);
    expect(ids([src("Machine Bench Press", "machine")])).toEqual(["machines"]);
    expect(ids([src("Incline Push-Up", "body only")])).toEqual(["bodyweight"]);
  });
  it("custom exercises without equipment are read from their name", () => {
    expect(ids([src("Press Machine", null, 50)])).toEqual(["machines"]);
    expect(ids([src("DB Curl", null, 10)])).toEqual(["dumbbells"]);
    expect(ids([src("Smith Squat", null, 50)])).toEqual(["machines"]);
    expect(ids([src("Slow March", null, undefined, "lb", { trackingType: "timed" })])).toEqual(["bodyweight"]);
    expect(ids([src("Mystery Lift", null, 50)])).toEqual([]);
  });
  it("kettlebells and bands are not lost", () => {
    expect(ids([src("Swing", "kettlebells", 35), src("Pull Apart", "bands"), src("Curl", "e-z curl bar", 40)])).toEqual(["barbell", "kettlebells", "bands"]);
  });
});
