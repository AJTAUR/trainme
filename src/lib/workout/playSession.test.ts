import { describe, expect, it } from "vitest";
import { FIXTURE_BANK, ownerWorkout } from "./ownerShape.fixture";
import {
  editExerciseTargets, logSetById, playQueueOf, setForStep, setStatusOf, skipSetById, stepStatus, SKIPPED_NOTE,
} from "./playSession";
import { loggedSetCount, logSet, swapExercise } from "./session";

const T = new Date("2026-12-25T10:05:00.000Z");
const later = (s: number) => new Date(T.getTime() + s * 1000);

describe("playQueueOf (the queue is read from the session snapshot)", () => {
  it("plays the owner-shaped workout in order: warm-up x3, machines 2x3, superset A/B x3, core x4 x2", () => {
    const q = playQueueOf(ownerWorkout());
    expect(q).toHaveLength(3 + 6 + 6 + 8);
    expect(q.slice(0, 3).map((s) => s.kind)).toEqual(["timed", "timed", "timed"]);
    expect(q.slice(0, 3).map((s) => s.targets.durationSec)).toEqual([30, 30, 45]);
    // Machines A: 3 sets of the first item, then 3 of the second (repeats 1)
    expect(q.slice(3, 9).map((s) => `${s.exerciseIndex}:${s.setIndex}`)).toEqual(["3:0", "3:1", "3:2", "4:0", "4:1", "4:2"]);
    // Superset repeats 3: A B A B A B
    expect(q.slice(9, 15).map((s) => `${s.exerciseIndex}r${s.round}`)).toEqual(["5r1", "6r1", "5r2", "6r2", "5r3", "6r3"]);
    expect(q[9]).toMatchObject({ rounds: 3, round: 1, section: "Superset", setsPerRound: 1 });
    // Core repeats 2 with 4 items
    expect(q.slice(15).map((s) => `${s.exerciseIndex}r${s.round}`)).toEqual(["7r1", "8r1", "9r1", "10r1", "7r2", "8r2", "9r2", "10r2"]);
  });

  it("takes each step's targets from its set row (weight, reps, seconds)", () => {
    const q = playQueueOf(ownerWorkout());
    expect(q[3].targets).toMatchObject({ reps: 10, weight: 30, unit: "lb" });
    expect(q[6].targets).toMatchObject({ reps: 12, weight: 40 });
  });

  it("maps every step to exactly one set row, without sharing", () => {
    const w = ownerWorkout();
    const ids = playQueueOf(w).map((s) => setForStep(w, s)?.id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("reads a workout started before sections existed as one section", () => {
    const w = ownerWorkout();
    const old = {
      ...w,
      exercises: w.exercises.map((e) => ({ ...e, snapshot: { ...e.snapshot, section: undefined, sectionPosition: undefined, sectionRepeats: undefined, setsPerRound: undefined } })),
      // the old runner had no repeats: each exercise had its own number of sets
      sets: w.sets.filter((s) => s.setNumber <= 3),
    };
    const q = playQueueOf(old);
    expect(new Set(q.map((s) => s.sectionIndex)).size).toBe(1);
    expect(q.every((s) => s.rounds === 1)).toBe(true);
  });
});

describe("step status and logging by set id", () => {
  it("logs a specific set, and logging it again replaces the log", () => {
    let w = ownerWorkout();
    const step = playQueueOf(w)[3];
    const id = setForStep(w, step)!.id;
    w = logSetById(w, id, { actualReps: 8, actualWeight: 30 }, T);
    expect(stepStatus(w, step)).toBe("done");
    expect(loggedSetCount(w)).toBe(1);
    w = logSetById(w, id, { actualReps: 10, actualWeight: 35 }, later(60));
    const row = setForStep(w, step)!;
    expect(row).toMatchObject({ actualReps: 10, actualWeight: 35, completedAt: later(60).toISOString() });
    expect(loggedSetCount(w)).toBe(1);
    expect(Date.parse(row.updatedAt)).toBeGreaterThan(Date.parse(T.toISOString()));
  });

  it("defaults actuals to the targets and keeps the timed duration", () => {
    let w = ownerWorkout();
    const timed = playQueueOf(w)[0];
    w = logSetById(w, setForStep(w, timed)!.id, { durationSec: 30 }, T);
    expect(setForStep(w, timed)).toMatchObject({ durationSec: 30, actualReps: null });
    const reps = playQueueOf(w)[3];
    w = logSetById(w, setForStep(w, reps)!.id, {}, T);
    expect(setForStep(w, reps)).toMatchObject({ actualReps: 10, actualWeight: 30 });
  });

  it("a skipped set is recorded as skipped and does not count as completed", () => {
    let w = ownerWorkout();
    const step = playQueueOf(w)[4];
    w = skipSetById(w, setForStep(w, step)!.id, T);
    expect(stepStatus(w, step)).toBe("skipped");
    expect(setForStep(w, step)).toMatchObject({ completedAt: null, note: SKIPPED_NOTE });
    expect(loggedSetCount(w)).toBe(0);
  });

  it("doing a skipped set later clears the skip; skipping a done set removes its log", () => {
    let w = ownerWorkout();
    const step = playQueueOf(w)[4];
    const id = setForStep(w, step)!.id;
    w = skipSetById(w, id, T);
    w = logSetById(w, id, {}, later(5));
    expect(setForStep(w, step)).toMatchObject({ note: null });
    expect(stepStatus(w, step)).toBe("done");
    w = skipSetById(w, id, later(9));
    expect(setForStep(w, step)).toMatchObject({ completedAt: null, actualReps: null, note: SKIPPED_NOTE });
  });

  it("setStatusOf reads the row", () => {
    const w = ownerWorkout();
    expect(setStatusOf(w.sets[0])).toBe("pending");
  });

  it("every mutation bumps updatedAt past the old one even in the same millisecond", () => {
    let w = ownerWorkout(T);
    const step = playQueueOf(w)[3];
    const before = setForStep(w, step)!.updatedAt;
    w = logSetById(w, setForStep(w, step)!.id, {}, new Date(before));
    expect(Date.parse(setForStep(w, step)!.updatedAt)).toBeGreaterThan(Date.parse(before));
  });

  it("does nothing once the workout has ended", () => {
    const w = { ...ownerWorkout(), session: { ...ownerWorkout().session, status: "completed" as const } };
    const step = playQueueOf(w)[0];
    expect(logSetById(w, setForStep(w, step)!.id, {}, T)).toBe(w);
    expect(skipSetById(w, setForStep(w, step)!.id, T)).toBe(w);
  });
});

describe("a swap keeps the queue shape", () => {
  it("completed sets stay on the original row; the rest follow the new exercise", () => {
    let w = ownerWorkout();
    const first = playQueueOf(w)[3];
    w = logSet(w, w.exercises.find((e) => e.position === 3)!.id, {}, T);
    w = swapExercise(w, 3, FIXTURE_BANK.ex9!, later(5));
    const q = playQueueOf(w);
    expect(q).toHaveLength(23);
    expect(stepStatus(w, first)).toBe("done");
    expect(setForStep(w, q[3])!.sessionExerciseId).not.toBe(setForStep(w, q[4])!.sessionExerciseId);
    expect(q[4].exerciseId).toBe("ex9");
    expect(q[3].exerciseId).toBe("ex3");
    expect(stepStatus(w, q[4])).toBe("pending");
  });
});

describe("editExerciseTargets (this workout only)", () => {
  it("changes reps/weight of the sets of every round, keeping completed sets as they are", () => {
    let w = ownerWorkout();
    const q0 = playQueueOf(w);
    w = logSetById(w, setForStep(w, q0[9])!.id, { actualReps: 12, actualWeight: 15 }, T);
    w = editExerciseTargets(w, 5, [{ reps: 8, weight: 25, unit: "lb" }], later(3));
    const q = playQueueOf(w);
    expect(q.filter((s) => s.exerciseIndex === 5).map((s) => s.targets.reps)).toEqual([12, 8, 8]);
    expect(setForStep(w, q[9])).toMatchObject({ actualReps: 12, targetReps: 12, completedAt: T.toISOString() });
    expect(q[11].targets).toMatchObject({ reps: 8, weight: 25 });
  });

  it("edits the seconds of a timed exercise", () => {
    let w = ownerWorkout();
    w = editExerciseTargets(w, 0, [{ durationSec: 50 }], T);
    expect(playQueueOf(w)[0].targets.durationSec).toBe(50);
  });

  it("adds and removes a set when the section does not repeat and the exercise has not been started", () => {
    let w = ownerWorkout();
    w = editExerciseTargets(w, 3, [{ reps: 10, weight: 30, unit: "lb" }, { reps: 10, weight: 30, unit: "lb" }, { reps: 10, weight: 30, unit: "lb" }, { reps: 8, weight: 35, unit: "lb" }], T);
    expect(playQueueOf(w).filter((s) => s.exerciseIndex === 3)).toHaveLength(4);
    w = editExerciseTargets(w, 3, [{ reps: 10, weight: 30, unit: "lb" }], later(2));
    expect(playQueueOf(w).filter((s) => s.exerciseIndex === 3)).toHaveLength(1);
    expect(playQueueOf(w)).toHaveLength(23 - 2);
  });

  it("refuses a different number of sets in a repeating section or after a set was done", () => {
    const w = ownerWorkout();
    const two = [{ reps: 1 }, { reps: 2 }];
    expect(playQueueOf(editExerciseTargets(w, 5, two, T))).toHaveLength(23);
    const done = logSetById(w, setForStep(w, playQueueOf(w)[3])!.id, {}, T);
    expect(playQueueOf(editExerciseTargets(done, 3, [{ reps: 5 }], T)).filter((s) => s.exerciseIndex === 3)).toHaveLength(3);
  });
});

describe("rowForStep", () => {
  it("is the exercise that did the set, the new one for sets still to do", async () => {
    const { rowForStep } = await import("./playSession");
    let w = ownerWorkout();
    w = logSet(w, w.exercises.find((e) => e.position === 3)!.id, {}, T);
    w = swapExercise(w, 3, FIXTURE_BANK.ex9!, later(5));
    const q = playQueueOf(w);
    expect(rowForStep(w, q[3])!.snapshot.exerciseId).toBe("ex3");
    expect(rowForStep(w, q[4])!.snapshot.exerciseId).toBe("ex9");
  });
});

describe("noteSetById", () => {
  it("saves and clears a note on a set, never colliding with the skip marker", async () => {
    const { noteSetById } = await import("./playSession");
    let w = ownerWorkout();
    const q = playQueueOf(w);
    const id = setForStep(w, q[3])!.id;
    w = noteSetById(w, id, "  felt heavy ", T);
    expect(setForStep(w, q[3])!.note).toBe("felt heavy");
    w = noteSetById(w, id, "skipped", later(1));
    expect(setStatusOf(setForStep(w, q[3])!)).toBe("pending");
    w = noteSetById(w, id, "", later(2));
    expect(setForStep(w, q[3])!.note).toBeNull();
  });
});
