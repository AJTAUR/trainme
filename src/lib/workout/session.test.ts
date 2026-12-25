import { describe, expect, it } from "vitest";
import type { TemplateItem } from "@/lib/templates";
import {
  abandon, addSet, currentExerciseAt, diffWorkout, editSet, finish, isStale, logSet, orderedExercises, pauseSession,
  previousPerformance, resumeSession, startSession, swapExercise, undoSet, type ExerciseInfo, type SetSummary,
} from "./session";
import type { ActiveWorkout } from "@/lib/sync/types";
import { parseSyncBatch } from "@/lib/sync/validate";
import { buildPlayQueue, normalizeTemplate } from "./sections";

const ex = (id: string, name: string, muscles: string[] = ["chest"]): ExerciseInfo => ({
  id, name, primaryMuscles: muscles, imageUrls: [`https://img/${id}/0.jpg`, `https://img/${id}/1.jpg`], mediaUrl: null,
});
const BANK: Record<string, ExerciseInfo> = {
  bench: ex("bench", "Bench Press"),
  row: ex("row", "Cable Row", ["middle back"]),
  plank: ex("plank", "Plank", ["abdominals"]),
  cable_fly: ex("cable_fly", "Cable Fly"),
  db_fly: ex("db_fly", "Dumbbell Fly"),
};
const items: TemplateItem[] = [
  { exerciseId: "bench", trackingType: "weighted_reps", sets: 3, reps: 8, weight: 135, unit: "lb" },
  { exerciseId: "row", trackingType: "weighted_reps", sets: 3, reps: 10, weight: 22.5, unit: "kg" },
  { exerciseId: "plank", trackingType: "timed", sets: 2, durationSec: 45, unit: "lb" },
  { exerciseId: "cable_fly", trackingType: "weighted_reps", sets: 3, reps: 12, weight: 25, unit: "lb" },
];
const template = { id: "t1", name: "Push", items };

const T0 = new Date("2026-12-10T07:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const MIN = 60_000;

function ids() {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
}
const start = (now = T0) => startSession(template, BANK, now, "America/New_York", { newId: ids() });
const setsOf = (w: ActiveWorkout, position: number) => {
  const e = w.exercises.find((x) => x.position === position)!;
  return w.sets.filter((s) => s.sessionExerciseId === e.id).sort((a, b) => a.setNumber - b.setNumber);
};
const exAt = (w: ActiveWorkout, position: number) => w.exercises.find((x) => x.position === position)!;
const currentAt = (w: ActiveWorkout, position: number) => currentExerciseAt(w, position)!;

/** Every row in `after` that changed vs `before` must have a strictly later updatedAt. */
function expectMonotonic(before: ActiveWorkout, after: ActiveWorkout) {
  const prev = new Map<string, { updatedAt: string; json: string }>();
  for (const r of [before.session, ...before.exercises, ...before.sets]) {
    prev.set(r.id, { updatedAt: r.updatedAt, json: JSON.stringify(r) });
  }
  for (const r of [after.session, ...after.exercises, ...after.sets]) {
    const p = prev.get(r.id);
    if (!p) continue;
    expect(Date.parse(r.updatedAt)).toBeGreaterThanOrEqual(Date.parse(p.updatedAt));
    if (JSON.stringify(r) !== p.json) expect(Date.parse(r.updatedAt)).toBeGreaterThan(Date.parse(p.updatedAt));
  }
}

describe("startSession", () => {
  it("builds an active session with one exercise per template item and planned sets carrying targets", () => {
    const w = start();
    expect(w.session).toMatchObject({
      status: "active", startedAt: T0.toISOString(), endedAt: null, pausedMs: 0,
      timezone: "America/New_York", updatedAt: T0.toISOString(),
    });
    expect(w.templateName).toBe("Push");
    expect(w.exercises.map((e) => e.position)).toEqual([0, 1, 2, 3]);
    expect(exAt(w, 0).snapshot).toEqual({
      exerciseId: "bench", name: "Bench Press", muscles: ["chest"],
      media: ["https://img/bench/0.jpg", "https://img/bench/1.jpg"], mediaUrl: null,
      section: "Workout", sectionPosition: 0, sectionRepeats: 1, setsPerRound: 3,
    });
    expect(exAt(w, 2).snapshot.targetDurationSec).toBe(45);
    expect(exAt(w, 2).trackingType).toBe("timed");
    expect(setsOf(w, 0)).toHaveLength(3);
    expect(setsOf(w, 0)[0]).toMatchObject({
      setNumber: 1, targetReps: 8, targetWeight: 135, unit: "lb",
      actualReps: null, actualWeight: null, completedAt: null, durationSec: null,
    });
    expect(setsOf(w, 1)[0]).toMatchObject({ targetWeight: 22.5, unit: "kg" });
    const allIds = [w.session.id, ...w.exercises.map((e) => e.id), ...w.sets.map((s) => s.id)];
    expect(new Set(allIds).size).toBe(allIds.length);
  });

  it("uses crypto.randomUUID by default and falls back to the id when the exercise is unknown", () => {
    const w = startSession({ id: "t", name: "X", items: [{ exerciseId: "mystery", trackingType: "bodyweight_reps", sets: 1, reps: 5, unit: "lb" }] }, {}, T0, "UTC");
    expect(w.session.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(w.exercises[0].snapshot).toMatchObject({ exerciseId: "mystery", name: "mystery", muscles: [], media: [] });
  });
});

describe("logSet / editSet / addSet", () => {
  it("logSet completes the next planned set using targets unless actuals are given", () => {
    const w0 = start();
    const bench = exAt(w0, 0).id;
    const w1 = logSet(w0, bench, {}, at(MIN));
    expect(setsOf(w1, 0)[0]).toMatchObject({ actualReps: 8, actualWeight: 135, completedAt: at(MIN).toISOString() });
    expect(setsOf(w1, 0)[1].completedAt).toBeNull();
    const w2 = logSet(w1, bench, { actualReps: 6 }, at(2 * MIN));
    expect(setsOf(w2, 0)[1]).toMatchObject({ actualReps: 6, actualWeight: 135, setNumber: 2 });
    expectMonotonic(w0, w1);
    expectMonotonic(w1, w2);
  });

  it("logSet on a timed exercise stores durationSec", () => {
    const w0 = start();
    const w1 = logSet(w0, exAt(w0, 2).id, { durationSec: 45 }, at(MIN));
    expect(setsOf(w1, 2)[0]).toMatchObject({ durationSec: 45, completedAt: at(MIN).toISOString() });
  });

  it("logSet appends a set when every planned set is already done", () => {
    let w = start();
    const plank = exAt(w, 2).id;
    w = logSet(w, plank, {}, at(1));
    w = logSet(w, plank, {}, at(2));
    w = logSet(w, plank, {}, at(3));
    expect(setsOf(w, 2).map((s) => s.setNumber)).toEqual([1, 2, 3]);
    expect(setsOf(w, 2).every((s) => s.completedAt)).toBe(true);
  });

  it("editing actual reps/weight leaves the targets intact", () => {
    const w0 = start();
    const setId = setsOf(w0, 0)[0].id;
    const w1 = editSet(w0, setId, { actualReps: 5, actualWeight: 140 }, at(MIN));
    expect(setsOf(w1, 0)[0]).toMatchObject({ actualReps: 5, actualWeight: 140, targetReps: 8, targetWeight: 135 });
    expect(setsOf(w1, 0)[0].completedAt).toBeNull();
    expectMonotonic(w0, w1);
  });

  it("keeps a 22.5 lb decimal weight exactly (not rounded)", () => {
    const w0 = start();
    const w1 = logSet(w0, exAt(w0, 3).id, { actualWeight: 22.5 }, at(MIN));
    expect(setsOf(w1, 3)[0].actualWeight).toBe(22.5);
    expect(setsOf(w1, 3)[0].unit).toBe("lb");
    const w2 = editSet(w1, setsOf(w1, 3)[1].id, { actualWeight: 22.5 }, at(2 * MIN));
    expect(setsOf(w2, 3)[1].actualWeight).toBe(22.5);
  });

  it("editSet with no actual change returns the same workout (no bump)", () => {
    const w0 = start();
    const w1 = editSet(w0, setsOf(w0, 0)[0].id, {}, at(MIN));
    expect(w1).toBe(w0);
  });

  it("addSet appends a planned set copying the last set's targets and unit", () => {
    const w0 = start();
    const w1 = addSet(w0, exAt(w0, 1).id, at(MIN), { newId: () => "99999999-9999-4999-8999-999999999999" });
    const s = setsOf(w1, 1);
    expect(s).toHaveLength(4);
    expect(s[3]).toMatchObject({
      id: "99999999-9999-4999-8999-999999999999", setNumber: 4, targetReps: 10, targetWeight: 22.5, unit: "kg",
      completedAt: null, updatedAt: at(MIN).toISOString(),
    });
  });
});

describe("swapExercise", () => {
  it("Cable Fly -> Dumbbell Fly at position 3 with a completed set: original row keeps its completed set, a new row at the same position takes the remaining sets", () => {
    const before = structuredClone(template);
    let w = start();
    const fly = exAt(w, 3);
    w = logSet(w, fly.id, { actualWeight: 30 }, at(MIN));
    w = editSet(w, setsOf(w, 3)[1].id, { actualReps: 9 }, at(2 * MIN)); // planned, not completed
    const prev = w;
    const swapped = swapExercise(w, 3, BANK.db_fly, at(3 * MIN), { newId: () => "77777777-7777-4777-8777-777777777777" });

    // Original row: untouched, still Cable Fly, only its completed set.
    const orig = swapped.exercises.find((x) => x.id === fly.id)!;
    expect(orig).toEqual(fly);
    expect(orig.snapshot.exerciseId).toBe("cable_fly");
    const origSets = swapped.sets.filter((x) => x.sessionExerciseId === fly.id);
    expect(origSets).toEqual([setsOf(prev, 3)[0]]);

    // Replacement row: new id, same position, replacedFrom, new snapshot, old tracking type.
    const e = currentAt(swapped, 3);
    expect(e.id).toBe("77777777-7777-4777-8777-777777777777");
    expect(e).toMatchObject({ position: 3, replacedFrom: "cable_fly", trackingType: "weighted_reps", sessionId: w.session.id });
    expect(e.snapshot).toMatchObject({ exerciseId: "db_fly", name: "Dumbbell Fly", media: BANK.db_fly.imageUrls });
    const moved = swapped.sets.filter((x) => x.sessionExerciseId === e.id).sort((a, b) => a.setNumber - b.setNumber);
    expect(moved.map((x) => x.id)).toEqual([setsOf(prev, 3)[1].id, setsOf(prev, 3)[2].id]); // moved, same ids
    expect(moved.map((x) => x.setNumber)).toEqual([1, 2]);
    expect(moved[0]).toMatchObject({ targetReps: 12, targetWeight: 25, unit: "lb", actualReps: null, actualWeight: null, completedAt: null });
    expect(swapped.exercises.filter((x) => x.position !== 3)).toEqual(prev.exercises.filter((x) => x.position !== 3));
    expect(swapped.sets).toHaveLength(prev.sets.length);
    expect(template).toEqual(before);
    expectMonotonic(prev, swapped);
    expect(diffWorkout(prev, swapped).sessionExercises.map((x) => x.id)).toEqual([e.id]);
  });

  it("with no completed sets swaps in place (same row id), keeping targets", () => {
    const w = start();
    const fly = exAt(w, 3);
    const swapped = swapExercise(w, 3, BANK.db_fly, at(MIN));
    expect(swapped.exercises).toHaveLength(w.exercises.length);
    const e = currentAt(swapped, 3);
    expect(e).toMatchObject({ id: fly.id, position: 3, replacedFrom: "cable_fly" });
    expect(e.snapshot.exerciseId).toBe("db_fly");
    expect(setsOf(swapped, 3).map((x) => [x.id, x.targetReps, x.targetWeight])).toEqual(setsOf(w, 3).map((x) => [x.id, 12, 25]));
  });

  it("A -> B -> C in place keeps the original replacedFrom (chain start)", () => {
    let w = start();
    w = swapExercise(w, 3, BANK.db_fly, at(MIN));
    w = swapExercise(w, 3, ex("pec_deck", "Pec Deck"), at(2 * MIN));
    expect(w.exercises.filter((x) => x.position === 3)).toHaveLength(1);
    expect(currentAt(w, 3)).toMatchObject({ replacedFrom: "cable_fly" });
    expect(currentAt(w, 3).snapshot.exerciseId).toBe("pec_deck");
  });

  it("A (done sets) -> B (done sets) -> C keeps every completed set on its own exercise and swaps the current row", () => {
    let w = start();
    w = logSet(w, exAt(w, 3).id, {}, at(MIN));
    w = swapExercise(w, 3, BANK.db_fly, at(2 * MIN));
    w = logSet(w, currentAt(w, 3).id, { actualWeight: 20 }, at(3 * MIN));
    w = swapExercise(w, 3, ex("pec_deck", "Pec Deck"), at(4 * MIN));
    const rows = w.exercises.filter((x) => x.position === 3);
    expect(rows.map((x) => x.snapshot.exerciseId)).toEqual(["cable_fly", "db_fly", "pec_deck"]);
    expect(rows.map((x) => x.replacedFrom)).toEqual([null, "cable_fly", "db_fly"]);
    const done = (id: string) => w.sets.filter((x) => x.sessionExerciseId === id).map((x) => [x.setNumber, x.completedAt !== null]);
    expect(done(rows[0].id)).toEqual([[1, true]]);
    expect(done(rows[1].id)).toEqual([[1, true]]);
    expect(done(rows[2].id)).toEqual([[1, false]]);
  });

  it("keeps the target duration when swapping a timed exercise", () => {
    const w = start();
    const swapped = swapExercise(w, 2, ex("side_plank", "Side Plank", ["abdominals"]), at(MIN));
    expect(exAt(swapped, 2).snapshot.targetDurationSec).toBe(45);
    expect(exAt(swapped, 2).trackingType).toBe("timed");
  });

  it("returns the workout unchanged for an unknown position", () => {
    const w = start();
    expect(swapExercise(w, 42, BANK.db_fly, at(MIN))).toBe(w);
  });

  it("timed -> weighted with no completed sets switches in place with rep/weight targets", () => {
    const w = start();
    const plank = exAt(w, 2);
    const swapped = swapExercise(w, 2, BANK.bench, at(MIN), { trackingType: "weighted_reps" });
    const e = currentAt(swapped, 2);
    expect(e.id).toBe(plank.id);
    expect(e.trackingType).toBe("weighted_reps");
    expect(e.snapshot.targetDurationSec).toBeUndefined();
    const sets = setsOf(swapped, 2);
    expect(sets).toHaveLength(2);
    for (const s of sets) expect(s).toMatchObject({ targetReps: 10, targetWeight: 0, unit: "lb", durationSec: null, completedAt: null });
    expectMonotonic(w, swapped);
    expect(diffWorkout(w, swapped).sets.map((x) => x.id).sort()).toEqual(sets.map((x) => x.id).sort());
  });

  it("weighted -> timed gets a 30 s target and no reps/weight; -> bodyweight gets 10 reps and no weight", () => {
    const w = start();
    const timed = swapExercise(w, 0, BANK.plank, at(MIN), { trackingType: "timed" });
    expect(currentAt(timed, 0)).toMatchObject({ trackingType: "timed", snapshot: { targetDurationSec: 30 } });
    for (const s of setsOf(timed, 0)) expect(s).toMatchObject({ targetReps: null, targetWeight: null });
    const bw = swapExercise(w, 1, ex("pullup", "Pull-up"), at(MIN), { trackingType: "bodyweight_reps" });
    expect(currentAt(bw, 1).trackingType).toBe("bodyweight_reps");
    for (const s of setsOf(bw, 1)) expect(s).toMatchObject({ targetReps: 10, targetWeight: null, unit: "kg" });
  });

  it("type change with completed sets: the new row has the new type, the old row and its done sets are untouched", () => {
    let w = start();
    const plank = exAt(w, 2);
    w = logSet(w, plank.id, { durationSec: 40 }, at(MIN));
    const prev = w;
    const swapped = swapExercise(w, 2, BANK.bench, at(2 * MIN), { trackingType: "weighted_reps", newId: () => "88888888-8888-4888-8888-888888888888" });
    expect(swapped.exercises.find((x) => x.id === plank.id)).toEqual(plank);
    expect(swapped.sets.filter((x) => x.sessionExerciseId === plank.id)).toEqual([setsOf(prev, 2)[0]]);
    const e = currentAt(swapped, 2);
    expect(e).toMatchObject({ id: "88888888-8888-4888-8888-888888888888", trackingType: "weighted_reps", replacedFrom: "plank" });
    expect(e.snapshot.targetDurationSec).toBeUndefined();
    const moved = swapped.sets.filter((x) => x.sessionExerciseId === e.id);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ setNumber: 1, targetReps: 10, targetWeight: 0, completedAt: null });
  });

  it("same tracking type passed explicitly keeps the old targets", () => {
    const w = start();
    const swapped = swapExercise(w, 0, BANK.db_fly, at(MIN), { trackingType: "weighted_reps" });
    for (const s of setsOf(swapped, 0)) expect(s).toMatchObject({ targetReps: 8, targetWeight: 135 });
  });
});

describe("template link (local only)", () => {
  it("startSession remembers the template id and its exercise ids by position, and nothing of it is synced", () => {
    const w = start();
    expect(w.templateId).toBe("t1");
    expect(w.templateExerciseIds).toEqual(["bench", "row", "plank", "cable_fly"]);
    const batch = JSON.stringify(diffWorkout(null, w));
    expect(batch).not.toContain("templateId");
    expect(batch).not.toContain("templateExerciseIds");
  });
});

describe("pause / resume", () => {
  it("accumulates pausedMs exactly across several pauses", () => {
    let w = start();
    w = pauseSession(w, at(10 * MIN));
    expect(w.session.status).toBe("paused");
    w = resumeSession(w, at(13 * MIN));
    expect(w.session).toMatchObject({ status: "active", pausedMs: 3 * MIN });
    w = pauseSession(w, at(20 * MIN));
    w = resumeSession(w, at(20 * MIN + 1_500));
    expect(w.session.pausedMs).toBe(3 * MIN + 1_500);
    expect(w.pausedAt).toBeNull();
  });

  it("pause is a no-op when already paused, resume a no-op when active", () => {
    const w = start();
    expect(resumeSession(w, at(MIN))).toBe(w);
    const p = pauseSession(w, at(MIN));
    expect(pauseSession(p, at(2 * MIN))).toBe(p);
  });
});

describe("finish / abandon", () => {
  it("finish with zero logged sets is abandoned", () => {
    const w = finish(start(), at(30 * MIN));
    expect(w.session).toMatchObject({ status: "abandoned", endedAt: at(30 * MIN).toISOString() });
  });

  it("finish with one logged set is completed with endedAt", () => {
    const w0 = start();
    const w1 = logSet(w0, exAt(w0, 0).id, {}, at(MIN));
    const w2 = finish(w1, at(40 * MIN));
    expect(w2.session).toMatchObject({ status: "completed", endedAt: at(40 * MIN).toISOString() });
    expectMonotonic(w1, w2);
  });

  it("finish while paused counts the open pause into pausedMs", () => {
    let w = start();
    w = logSet(w, exAt(w, 0).id, {}, at(MIN));
    w = pauseSession(w, at(10 * MIN));
    w = finish(w, at(15 * MIN));
    expect(w.session).toMatchObject({ status: "completed", pausedMs: 5 * MIN });
  });

  it("abandon always abandons; finishing an ended workout is a no-op", () => {
    let w = start();
    w = logSet(w, exAt(w, 0).id, {}, at(MIN));
    const a = abandon(w, at(2 * MIN));
    expect(a.session).toMatchObject({ status: "abandoned", endedAt: at(2 * MIN).toISOString() });
    expect(finish(a, at(3 * MIN))).toBe(a);
  });
});

describe("undoSet", () => {
  it("un-completes a set (actuals back to null, targets kept) so a one-set workout finishes as abandoned", () => {
    const w0 = start();
    const w1 = logSet(w0, exAt(w0, 0).id, { actualReps: 6 }, at(MIN));
    const setId = setsOf(w1, 0)[0].id;
    const w2 = undoSet(w1, setId, at(2 * MIN));
    expect(setsOf(w2, 0)[0]).toMatchObject({ completedAt: null, actualReps: null, actualWeight: null, durationSec: null, targetReps: 8, targetWeight: 135 });
    expectMonotonic(w1, w2);
    expect(finish(w2, at(3 * MIN)).session.status).toBe("abandoned");
    expect(undoSet(w2, setId, at(4 * MIN))).toBe(w2); // already planned: no-op
  });
});

describe("ended workouts are read-only", () => {
  it("logSet/editSet/addSet/undoSet/swapExercise return the workout unchanged once finished or abandoned", () => {
    let w = start();
    w = logSet(w, exAt(w, 0).id, {}, at(MIN));
    for (const ended of [finish(w, at(2 * MIN)), abandon(w, at(2 * MIN))]) {
      const bench = exAt(ended, 0).id;
      expect(logSet(ended, bench, {}, at(3 * MIN))).toBe(ended);
      expect(editSet(ended, setsOf(ended, 0)[0].id, { actualReps: 1 }, at(3 * MIN))).toBe(ended);
      expect(addSet(ended, bench, at(3 * MIN))).toBe(ended);
      expect(undoSet(ended, setsOf(ended, 0)[0].id, at(3 * MIN))).toBe(ended);
      expect(swapExercise(ended, 3, BANK.db_fly, at(3 * MIN))).toBe(ended);
    }
  });
});

describe("orderedExercises", () => {
  it("orders by position, then each replacement after the row it replaced", () => {
    let w = start();
    w = logSet(w, exAt(w, 1).id, {}, at(MIN));
    w = swapExercise(w, 1, BANK.db_fly, at(2 * MIN));
    expect(orderedExercises(w).map((x) => [x.position, x.snapshot.exerciseId])).toEqual([
      [0, "bench"], [1, "row"], [1, "db_fly"], [2, "plank"], [3, "cable_fly"],
    ]);
  });
});

describe("updatedAt monotonicity", () => {
  it("every mutator strictly bumps changed rows even when the clock goes backwards or repeats", () => {
    const w0 = start(at(10 * MIN));
    const sameMs = at(10 * MIN);
    const earlier = at(0);
    const bench = exAt(w0, 0).id;
    const steps: ((w: ActiveWorkout) => ActiveWorkout)[] = [
      (w) => logSet(w, bench, {}, sameMs),
      (w) => editSet(w, setsOf(w, 0)[0].id, { actualReps: 3 }, earlier),
      (w) => addSet(w, bench, earlier),
      (w) => swapExercise(w, 3, BANK.db_fly, earlier),
      (w) => pauseSession(w, sameMs),
      (w) => resumeSession(w, earlier),
      (w) => finish(w, earlier),
    ];
    let w = w0;
    for (const step of steps) {
      const next = step(w);
      expect(next).not.toBe(w);
      expectMonotonic(w, next);
      w = next;
    }
    expect(w.session.pausedMs).toBe(0); // a backwards clock never makes pausedMs negative
  });
});

describe("isStale", () => {
  const H = 60 * MIN;
  it("11h59m since the last update is not stale; 12h01m is", () => {
    const w = start();
    expect(isStale(w, at(12 * H - MIN))).toBe(false);
    expect(isStale(w, at(12 * H + MIN))).toBe(true);
  });

  it("uses the latest updatedAt of any row, and only applies to active/paused sessions", () => {
    let w = start();
    w = logSet(w, exAt(w, 0).id, {}, at(5 * H));
    expect(isStale(w, at(12 * H + MIN))).toBe(false);
    expect(isStale(pauseSession(start(), at(MIN)), at(13 * H))).toBe(true);
    expect(isStale(finish(w, at(5 * H)), at(48 * H))).toBe(false);
  });
});

describe("diffWorkout", () => {
  it("returns only rows that are new or whose updatedAt changed", () => {
    const w0 = start();
    expect(diffWorkout(null, w0)).toEqual({ sessions: [w0.session], sessionExercises: w0.exercises, sets: w0.sets });
    const w1 = logSet(w0, exAt(w0, 0).id, {}, at(MIN));
    expect(diffWorkout(w0, w1)).toEqual({ sessions: [], sessionExercises: [], sets: [setsOf(w1, 0)[0]] });
  });
});

describe("previousPerformance", () => {
  const row = (sessionId: string, startedAt: string, exerciseId: string, setNumber: number, actualWeight: number): SetSummary => ({
    sessionId, startedAt, exerciseId, setNumber, actualReps: 12, actualWeight, unit: "lb", durationSec: null,
  });
  it("returns only the latest session's sets for the exercise, ordered by set number", () => {
    const history = [
      row("old", "2026-12-01T07:00:00.000Z", "bench", 1, 100),
      row("new", "2026-12-08T07:00:00.000Z", "bench", 2, 25),
      row("new", "2026-12-08T07:00:00.000Z", "bench", 1, 20),
      row("other", "2026-12-09T07:00:00.000Z", "squat", 1, 200),
    ];
    expect(previousPerformance(history, "bench").map((s) => [s.sessionId, s.setNumber, s.actualWeight]))
      .toEqual([["new", 1, 20], ["new", 2, 25]]);
    expect(previousPerformance(history, "nope")).toEqual([]);
  });
});

describe("sectioned templates", () => {
  const place = (section: string, sectionPosition: number, sectionRepeats: number) => ({ section, sectionPosition, sectionRepeats });
  const sectioned = { id: "t2", name: "Test Mix", items: [
    { exerciseId: "plank", trackingType: "timed", sets: 2, durationSec: 30, unit: "lb", ...place("Warm-up", 0, 1), setsDetail: [{ durationSec: 30 }, { durationSec: 45 }] },
    { exerciseId: "bench", trackingType: "weighted_reps", sets: 2, reps: 10, weight: 50, unit: "lb", note: "Slow", ...place("Superset", 1, 3),
      setsDetail: [{ reps: 10, weight: 50, unit: "lb" }, { reps: 8, weight: 25, unit: "kg" }] },
    { exerciseId: "row", trackingType: "weighted_reps", sets: 1, reps: 12, weight: 40, unit: "lb", ...place("Superset", 1, 3) },
  ] satisfies TemplateItem[] };
  const begin = () => startSession(sectioned, BANK, T0, "UTC", { newId: ids() });

  it("snapshots where each exercise sits, its sets per round and its note", () => {
    const w = begin();
    expect(exAt(w, 0).snapshot).toMatchObject({ ...place("Warm-up", 0, 1), setsPerRound: 2, targetDurationSec: 30, targetDurationsSec: [30, 45] });
    expect(exAt(w, 1).snapshot).toMatchObject({ ...place("Superset", 1, 3), setsPerRound: 2, note: "Slow" });
    expect(exAt(w, 1).snapshot).not.toHaveProperty("targetDurationsSec");
    expect(exAt(w, 2).snapshot).not.toHaveProperty("note");
  });

  it("plans the sets of every round, each with its own target and unit", () => {
    const w = begin();
    expect(setsOf(w, 1).map((s) => [s.setNumber, s.targetReps, s.targetWeight, s.unit])).toEqual([
      [1, 10, 50, "lb"], [2, 8, 25, "kg"], [3, 10, 50, "lb"], [4, 8, 25, "kg"], [5, 10, 50, "lb"], [6, 8, 25, "kg"],
    ]);
    expect(setsOf(w, 2)).toHaveLength(3);
  });

  it("the play queue points at exactly the session's rows", () => {
    const w = begin();
    const queue = buildPlayQueue(normalizeTemplate(sectioned));
    expect(queue).toHaveLength(w.sets.length);
    for (const step of queue) {
      expect(exAt(w, step.exerciseIndex).snapshot.exerciseId).toBe(step.exerciseId);
      expect(setsOf(w, step.exerciseIndex)[step.setIndex]).toMatchObject({ setNumber: step.setIndex + 1, targetReps: step.targets.reps ?? null });
    }
  });

  it("a plain template is one section called Workout", () => {
    expect(exAt(start(), 0).snapshot).toMatchObject({ ...place("Workout", 0, 1), setsPerRound: 3 });
  });

  it("a swapped exercise keeps its place in the workout, before and after logging a set", () => {
    const want = { ...place("Superset", 1, 3), setsPerRound: 2, note: "Slow", exerciseId: "db_fly" };
    const w = begin();
    expect(currentAt(swapExercise(w, 1, BANK.db_fly, at(MIN)), 1).snapshot).toMatchObject(want);
    const logged = logSet(w, exAt(w, 1).id, {}, at(MIN));
    expect(currentAt(swapExercise(logged, 1, BANK.db_fly, at(2 * MIN), { newId: ids() }), 1).snapshot).toMatchObject(want);
  });

  it("survives the sync payload check unchanged", () => {
    const batch = JSON.parse(JSON.stringify(diffWorkout(null, begin())));
    expect(parseSyncBatch(batch).sessionExercises).toEqual(batch.sessionExercises);
  });
});
