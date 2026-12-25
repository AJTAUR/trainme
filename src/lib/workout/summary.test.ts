import { describe, expect, it } from "vitest";
import { ownerWorkout } from "./ownerShape.fixture";
import { logSetById, playQueueOf, setForStep, skipSetById } from "./playSession";
import { summarize, noteTarget, withWorkoutNote } from "./summary";

const T = new Date("2026-12-25T10:30:00.000Z");

describe("summarize", () => {
  it("counts done and skipped sets, total volume in the user's unit, and active time", () => {
    let w = ownerWorkout(new Date("2026-12-25T10:00:00.000Z"));
    const q = playQueueOf(w);
    w = logSetById(w, setForStep(w, q[3])!.id, { actualReps: 10, actualWeight: 30 }, T); // 300 lb
    w = logSetById(w, setForStep(w, q[4])!.id, { actualReps: 5, actualWeight: 40 }, T); // 200 lb
    w = logSetById(w, setForStep(w, q[0])!.id, { durationSec: 30 }, T); // timed: no volume
    w = skipSetById(w, setForStep(w, q[5])!.id, T);
    w = { ...w, session: { ...w.session, pausedMs: 5 * 60_000 } };
    const s = summarize(w, "lb", T.getTime());
    expect(s).toMatchObject({ setsDone: 3, setsSkipped: 1, volume: 500, unit: "lb", activeMs: 25 * 60_000 });
    expect(summarize(w, "kg", T.getTime()).volume).toBeCloseTo(500 / 2.2046, 1);
  });
  it("a paused workout stops counting at the pause", () => {
    let w = ownerWorkout(new Date("2026-12-25T10:00:00.000Z"));
    w = { ...w, session: { ...w.session, status: "paused" }, pausedAt: "2026-12-25T10:10:00.000Z" };
    expect(summarize(w, "lb", Date.parse("2026-12-25T11:00:00.000Z")).activeMs).toBe(10 * 60_000);
  });
  it("is zero for an untouched workout", () => {
    expect(summarize(ownerWorkout(), "lb", Date.parse("2026-12-25T10:00:00.000Z"))).toMatchObject({ setsDone: 0, setsSkipped: 0, volume: 0 });
  });
});

describe("workout note", () => {
  it("is kept on the last logged set (there is no session note column)", () => {
    let w = ownerWorkout();
    const q = playQueueOf(w);
    expect(noteTarget(w)).toBeUndefined();
    w = logSetById(w, setForStep(w, q[3])!.id, {}, T);
    w = logSetById(w, setForStep(w, q[4])!.id, {}, new Date(T.getTime() + 1000));
    expect(noteTarget(w)!.id).toBe(setForStep(w, q[4])!.id);
    const noted = withWorkoutNote(w, "Felt strong", new Date(T.getTime() + 5000));
    expect(setForStep(noted, q[4])!.note).toBe("Felt strong");
    expect(withWorkoutNote(w, "   ", T)).toBe(w);
  });
});
