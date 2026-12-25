import { describe, expect, it } from "vitest";
import type { Template } from "@/lib/templates";
import {
  addItem, addSection, addSet, duplicateSet, emptyDraft, fromTemplate, moveItem, moveSection, removeItem, removeSection, removeSet,
  renameSection, setNote, setRepeats, setTracking, signature, swapExercise, toPayload, updateSet, validate, type Draft,
} from "./draft";

const bench = { id: "bench", name: "Test Bench", equipment: "barbell" };
const pushup = { id: "pushup", name: "Test Pushup", equipment: "body only" };

function withTwoExercises(): Draft {
  let d = emptyDraft();
  d = { ...d, name: "Upper" };
  d = addItem(d, d.sections[0].key, bench, "lb");
  d = addItem(d, d.sections[0].key, pushup, "lb");
  return d;
}

describe("sections", () => {
  it("starts with one empty section called Workout", () => {
    expect(emptyDraft().sections).toMatchObject([{ name: "Workout", repeats: 1, items: [] }]);
  });
  it("adds, renames, reorders and deletes", () => {
    let d = addSection(emptyDraft());
    expect(d.sections.map((s) => s.name)).toEqual(["Workout", "Section 2"]);
    d = renameSection(d, d.sections[1].key, "Superset");
    d = moveSection(d, d.sections[1].key, -1);
    expect(d.sections.map((s) => s.name)).toEqual(["Superset", "Workout"]);
    expect(moveSection(d, d.sections[0].key, -1)).toEqual(d); // already first
    d = removeSection(d, d.sections[0].key);
    expect(d.sections.map((s) => s.name)).toEqual(["Workout"]);
  });
  it("keeps repeats between 1 and 20", () => {
    const d = emptyDraft();
    const k = d.sections[0].key;
    expect(setRepeats(d, k, 0).sections[0].repeats).toBe(1);
    expect(setRepeats(d, k, 3).sections[0].repeats).toBe(3);
    expect(setRepeats(d, k, 99).sections[0].repeats).toBe(20);
    expect(setRepeats(d, k, Number.NaN).sections[0].repeats).toBe(1);
  });
});

describe("exercises and sets", () => {
  it("a new exercise has three sets of 10; body-only ones are bodyweight", () => {
    const d = withTwoExercises();
    const [a, b] = d.sections[0].items;
    expect(a).toMatchObject({ exerciseId: "bench", trackingType: "weighted_reps", unit: "lb" });
    expect(a.sets.map((s) => s.reps)).toEqual(["10", "10", "10"]);
    expect(b.trackingType).toBe("bodyweight_reps");
  });
  it("new exercises use the unit given", () => {
    let d = emptyDraft();
    d = addItem(d, d.sections[0].key, bench, "kg");
    expect(d.sections[0].items[0].unit).toBe("kg");
  });
  it("reorders and removes exercises", () => {
    let d = withTwoExercises();
    d = moveItem(d, d.sections[0].items[0].key, 1);
    expect(d.sections[0].items.map((i) => i.exerciseId)).toEqual(["pushup", "bench"]);
    d = removeItem(d, d.sections[0].items[0].key);
    expect(d.sections[0].items.map((i) => i.exerciseId)).toEqual(["bench"]);
  });
  it("swap keeps sets and note", () => {
    let d = withTwoExercises();
    const k = d.sections[0].items[0].key;
    d = setNote(d, k, "Slow");
    d = swapExercise(d, k, { id: "press", name: "Test Press" });
    expect(d.sections[0].items[0]).toMatchObject({ exerciseId: "press", name: "Test Press", note: "Slow" });
    expect(d.sections[0].items[0].sets).toHaveLength(3);
  });
  it("adds a set like the last one, duplicates in place, never drops below one", () => {
    let d = withTwoExercises();
    const item = () => d.sections[0].items[0];
    d = updateSet(d, item().key, item().sets[2].key, { reps: "8", weight: "50" });
    d = addSet(d, item().key);
    expect(item().sets.map((s) => [s.reps, s.weight])).toEqual([["10", ""], ["10", ""], ["8", "50"], ["8", "50"]]);
    d = duplicateSet(d, item().key, item().sets[0].key);
    expect(item().sets).toHaveLength(5);
    expect(new Set(item().sets.map((s) => s.key)).size).toBe(5);
    for (let i = 0; i < 10; i++) d = removeSet(d, item().key, item().sets[0].key);
    expect(item().sets).toHaveLength(1);
  });
  it("caps sets at 20", () => {
    let d = withTwoExercises();
    for (let i = 0; i < 30; i++) d = addSet(d, d.sections[0].items[0].key);
    expect(d.sections[0].items[0].sets).toHaveLength(20);
  });
  it("tracking type changes keep what still applies", () => {
    let d = withTwoExercises();
    const k = d.sections[0].items[0].key;
    d = updateSet(d, k, d.sections[0].items[0].sets[0].key, { weight: "50" });
    d = setTracking(d, k, "timed");
    expect(d.sections[0].items[0].sets[0]).toMatchObject({ seconds: "30", weight: "" });
    expect(toPayload({ ...d, name: "x" }).sections[0].items[0].sets[0]).toEqual({ durationSec: 30 });
    d = setTracking(d, k, "bodyweight_reps");
    expect(d.sections[0].items[0].sets[0].weight).toBe("");
  });
});

describe("validate", () => {
  it("accepts a good draft", () => expect(validate(withTwoExercises())).toEqual({}));
  it("needs a name and an exercise", () => {
    const errors = validate(emptyDraft());
    expect(errors.name).toMatch(/name/i);
    expect(errors.workout).toMatch(/at least one exercise/i);
  });
  it("checks minutes, set numbers and empty sections", () => {
    let d = withTwoExercises();
    d = { ...d, minutes: "0" };
    d = updateSet(d, d.sections[0].items[0].key, d.sections[0].items[0].sets[0].key, { reps: "" });
    d = updateSet(d, d.sections[0].items[0].key, d.sections[0].items[0].sets[1].key, { weight: "abc" });
    d = addSection(d);
    const errors = validate(d);
    expect(errors.minutes).toBeDefined();
    expect(errors[`set:${d.sections[0].items[0].sets[0].key}`]).toMatch(/Set 1: reps/);
    expect(errors[`set:${d.sections[0].items[0].sets[1].key}`]).toMatch(/Set 2: weight/);
    expect(errors[`section:${d.sections[1].key}`]).toMatch(/exercise/);
  });
  it("timed sets need seconds", () => {
    let d = withTwoExercises();
    d = setTracking(d, d.sections[0].items[0].key, "timed");
    d = updateSet(d, d.sections[0].items[0].key, d.sections[0].items[0].sets[0].key, { seconds: "0" });
    expect(Object.values(validate(d))[0]).toMatch(/seconds/);
  });
  it("accepts a typed decimal weight", () => {
    let d = withTwoExercises();
    d = updateSet(d, d.sections[0].items[0].key, d.sections[0].items[0].sets[0].key, { weight: "52.5" });
    expect(validate(d)).toEqual({});
    expect(toPayload(d).sections[0].items[0].sets[0]).toEqual({ reps: 10, weight: 52.5, unit: "lb" });
  });
});

describe("toPayload and fromTemplate", () => {
  const stored = {
    id: "t", name: "Mixed", kind: "extra", durationMins: 40, notes: "Easy", estimatedMinutes: 20, equipment: [], items: [],
    sections: [
      { name: "Warm-up", repeats: 1, items: [{ exerciseId: "march", name: "March", trackingType: "timed", sets: [{ durationSec: 60 }], note: "Easy" }] },
      { name: "Superset", repeats: 3, items: [
        { exerciseId: "press", name: "Press", trackingType: "weighted_reps", sets: [{ reps: 10, weight: 50, unit: "kg" }, { reps: 8, weight: 55, unit: "kg" }] },
        { exerciseId: "pushup", name: "Pushup", trackingType: "bodyweight_reps", sets: [{ reps: 15 }] },
      ] },
    ],
  } as unknown as Template;

  it("round trips a sectioned workout exactly, keeping each exercise's unit", () => {
    const d = fromTemplate(stored, "lb");
    expect(d.sections[1].items[0].unit).toBe("kg");
    expect(d.sections[1].items[1].unit).toBe("lb"); // no weight yet: the user's unit
    expect(validate(d)).toEqual({});
    expect(toPayload(d)).toEqual({
      name: "Mixed", kind: "extra", durationMins: 40, notes: "Easy",
      sections: stored.sections.map((s) => ({
        name: s.name, repeats: s.repeats,
        items: s.items.map((i) => ({ exerciseId: i.exerciseId, trackingType: i.trackingType, ...(i.note && { note: i.note }), sets: i.sets })),
      })),
    });
  });
  it("blank minutes and notes become null", () => {
    expect(toPayload({ ...emptyDraft(), name: "x" })).toMatchObject({ durationMins: null, notes: null });
  });
  it("signature ignores keys but sees edits", () => {
    const a = fromTemplate(stored, "lb");
    const b = fromTemplate(stored, "lb");
    expect(signature(a)).toBe(signature(b));
    expect(signature(renameSection(a, a.sections[0].key, "Changed"))).not.toBe(signature(a));
  });
});
