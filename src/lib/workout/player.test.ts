import { describe, expect, it } from "vitest";
import type { ActiveWorkout } from "@/lib/sync/types";
import { ownerWorkout } from "./ownerShape.fixture";
import {
  adjustTimer, applyEffects, completeSet, elapsedOf, initPlayer, jumpTo, pausePlayer, previousStep, remainingOf,
  resumePlayer, skipRest, skipSet, startSet, tick, DEFAULT_PLAYER_SETTINGS,
  type Effect, type PlayerSettings, type PlayerState,
} from "./player";
import { playQueueOf, setForStep, stepStatus } from "./playSession";
import { loggedSetCount } from "./session";

const T0 = Date.parse("2026-12-25T10:00:00.000Z");
const S = 1000;
const cfg: PlayerSettings = { ...DEFAULT_PLAYER_SETTINGS, getReadySec: 5, restSec: 60, supersetRestSec: 0, autoEndTimed: true, restEnabled: true, warnAtTen: true };

/** Drives the machine against a real session, the way the screen does. */
class Run {
  w: ActiveWorkout = ownerWorkout(new Date(T0));
  queue = playQueueOf(this.w);
  state: PlayerState;
  now = T0;
  effects: Effect[] = [];
  constructor(public settings: PlayerSettings = cfg) { this.state = initPlayer(this.queue, (i) => this.status(i)); }
  status = (i: number) => stepStatus(this.w, this.queue[i]);
  private take(r: { state: PlayerState; effects: Effect[] }) {
    this.state = r.state;
    this.effects.push(...r.effects);
    this.w = applyEffects(this.w, this.queue, r.effects);
  }
  at(sec: number) { this.now = T0 + sec * S; return this; }
  start() { this.take(startSet(this.state, this.queue, this.settings, this.now)); return this; }
  tick() { this.take(tick(this.state, this.queue, this.settings, this.now, this.status)); return this; }
  complete(patch = {}) { this.take(completeSet(this.state, this.queue, this.settings, this.now, patch, this.status)); return this; }
  skip() { this.take(skipSet(this.state, this.queue, this.settings, this.now, this.status)); return this; }
  pause() { this.state = pausePlayer(this.state, this.now); return this; }
  resume() { this.state = resumePlayer(this.state, this.now); return this; }
  adjust(d: number) { this.state = adjustTimer(this.state, d, this.now); return this; }
  skipRest() { this.state = skipRest(this.state); return this; }
  prev() { this.state = previousStep(this.state, this.queue); return this; }
  jump(i: number) { this.state = jumpTo(this.state, i, this.queue); return this; }
  get left() { return remainingOf(this.state, this.now); }
  get logged() { return loggedSetCount(this.w); }
}

describe("initial state", () => {
  it("opens on the first step, waiting for Start", () => {
    const r = new Run();
    expect(r.state).toMatchObject({ stepIndex: 0, phase: "idle", paused: false });
  });
  it("opens on the first set not done or skipped (a resumed workout)", () => {
    const r = new Run();
    r.start().at(5).tick().at(35).tick();
    const again = initPlayer(r.queue, r.status);
    expect(again.stepIndex).toBe(1);
  });
});

describe("timed set: get ready -> work -> rest", () => {
  it("counts the get-ready seconds, then the target, auto-completes at 0 and rests", () => {
    const r = new Run();
    r.at(1).start();
    expect(r.state).toMatchObject({ phase: "getReady", stepIndex: 0 });
    expect(r.left).toBe(5 * S);
    r.at(4).tick();
    expect(r.state.phase).toBe("getReady");
    expect(r.left).toBe(2 * S);
    r.at(6).tick();
    expect(r.state.phase).toBe("work");
    expect(r.left).toBe(30 * S); // work starts exactly when get-ready ended
    r.at(20).tick();
    expect(r.state.phase).toBe("work");
    expect(r.logged).toBe(0);
    r.at(36).tick();
    expect(r.state.phase).toBe("rest");
    expect(r.logged).toBe(1);
    expect(setForStep(r.w, r.queue[0])).toMatchObject({ durationSec: 30 });
    expect(r.state.stepIndex).toBe(1); // during rest the player looks at what comes next
    expect(r.left).toBe(60 * S - (36 - 36) * S);
    expect(r.effects.filter((e) => e.type === "cue").map((e) => (e as { kind: string }).kind)).toContain("end");
  });

  it("with get-ready 0 starts the work at once", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start();
    expect(r.state.phase).toBe("work");
    expect(r.left).toBe(30 * S);
  });

  it("warns once with 10 seconds left", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.at(0).start().at(19).tick();
    expect(r.effects.some((e) => e.type === "cue" && e.kind === "warn")).toBe(false);
    r.at(21).tick().at(25).tick();
    expect(r.effects.filter((e) => e.type === "cue" && e.kind === "warn")).toHaveLength(1);
  });

  it("does not warn when the setting is off", () => {
    const r = new Run({ ...cfg, getReadySec: 0, warnAtTen: false });
    r.start().at(25).tick();
    expect(r.effects.some((e) => e.type === "cue" && e.kind === "warn")).toBe(false);
  });

  it("with auto-end off it stays at 0:00 until Complete Set, which logs the time done", () => {
    const r = new Run({ ...cfg, getReadySec: 0, autoEndTimed: false });
    r.start().at(40).tick();
    expect(r.state.phase).toBe("work");
    expect(r.left).toBe(0);
    r.complete();
    expect(setForStep(r.w, r.queue[0])).toMatchObject({ durationSec: 40 });
    expect(r.state.phase).toBe("rest");
  });

  it("Complete Set early logs the seconds actually done", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start().at(12).complete();
    expect(setForStep(r.w, r.queue[0])).toMatchObject({ durationSec: 12 });
  });
});

describe("pause and resume are exact", () => {
  it("a pause freezes the countdown and the active time", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start().at(10).pause();
    expect(r.state.paused).toBe(true);
    expect(r.at(500).left).toBe(20 * S);
    expect(elapsedOf(r.state, r.now)).toBe(10 * S);
    r.at(510).resume();
    expect(r.left).toBe(20 * S);
    r.at(520).tick();
    expect(r.state.phase).toBe("work");
    expect(r.left).toBe(10 * S);
    r.at(530).tick();
    expect(r.state.phase).toBe("rest");
    expect(setForStep(r.w, r.queue[0])).toMatchObject({ durationSec: 30 });
  });

  it("a paused rest does not run out, and tick does nothing while paused", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start().at(30).tick();
    expect(r.state.phase).toBe("rest");
    r.at(40).pause().at(5000).tick();
    expect(r.state.phase).toBe("rest");
    expect(r.left).toBe(50 * S);
  });

  it("pause and resume are idempotent", () => {
    const r = new Run();
    r.start().at(2).pause().at(3).pause();
    expect(elapsedOf(r.state, r.now)).toBe(2 * S);
    r.at(9).resume().at(10).resume();
    expect(r.state.paused).toBe(false);
  });

  it("idle can be paused without breaking Start", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.pause().at(50).resume().start();
    expect(r.state.phase).toBe("work");
  });
});

describe("reload (timestamp based) at any step", () => {
  const roundTrip = (s: PlayerState) => JSON.parse(JSON.stringify(s)) as PlayerState;

  it("a countdown in progress picks up where the clock says", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start();
    const saved = roundTrip(r.state);
    expect(remainingOf(saved, T0 + 12 * S)).toBe(18 * S);
  });

  it("a timed set that ended while the app was gone is completed at its real end time, then the rest runs on from there", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start();
    r.state = roundTrip(r.state);
    r.at(50).tick(); // 20s after the set ended; rest (60s) still has 40s left
    expect(r.state.phase).toBe("rest");
    expect(r.left).toBe(40 * S);
    expect(setForStep(r.w, r.queue[0])!.completedAt).toBe(new Date(T0 + 30 * S).toISOString());
  });

  it("everything over while away: ends idle on the next step", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start().at(10_000).tick();
    expect(r.state).toMatchObject({ phase: "idle", stepIndex: 1 });
    expect(r.logged).toBe(1);
  });

  it("a paused workout stays paused after a reload however long it was away", () => {
    const r = new Run({ ...cfg, getReadySec: 0 });
    r.start().at(8).pause();
    r.state = roundTrip(r.state);
    r.at(100000).tick();
    expect(r.state).toMatchObject({ phase: "work", paused: true });
    expect(r.left).toBe(22 * S);
  });

  it("restores any step of the owner-shaped workout from its logged sets", () => {
    const r = new Run({ ...cfg, getReadySec: 0, restEnabled: false });
    for (let i = 0; i < 12; i++) r.jump(i).at(i * 100).start().at(i * 100 + 10).complete();
    const again = initPlayer(r.queue, r.status);
    expect(again.stepIndex).toBe(12);
    expect(again.phase).toBe("idle");
  });
});

describe("reps set", () => {
  it("Start Set runs an elapsed timer; Complete Set logs the actuals and rests", () => {
    const r = new Run();
    r.state = jumpTo(r.state, 3, r.queue);
    r.at(0).start();
    expect(r.state).toMatchObject({ phase: "work", durationMs: null });
    r.at(25);
    expect(elapsedOf(r.state, r.now)).toBe(25 * S);
    r.complete({ actualReps: 9, actualWeight: 35 });
    expect(setForStep(r.w, r.queue[3])).toMatchObject({ actualReps: 9, actualWeight: 35, completedAt: new Date(T0 + 25 * S).toISOString() });
    expect(r.state).toMatchObject({ phase: "rest", stepIndex: 4 });
    expect(r.left).toBe(60 * S);
  });

  it("never gets a get-ready countdown", () => {
    const r = new Run();
    r.jump(3).start();
    expect(r.state.phase).toBe("work");
  });

  it("rest disabled goes straight to the next set", () => {
    const r = new Run({ ...cfg, restEnabled: false });
    r.jump(3).start().complete();
    expect(r.state).toMatchObject({ phase: "idle", stepIndex: 4 });
  });
});

describe("rest", () => {
  const inRest = () => { const r = new Run(); r.jump(3).start().complete(); return r; };

  it("+15 and -15 change the countdown, never below zero", () => {
    const r = inRest();
    r.adjust(15);
    expect(r.left).toBe(75 * S);
    r.at(10).adjust(-15);
    expect(r.left).toBe(50 * S);
    r.adjust(-15).adjust(-15).adjust(-15).adjust(-15);
    expect(r.left).toBe(0);
  });

  it("adjusting a paused rest keeps it paused", () => {
    const r = inRest();
    r.at(10).pause().adjust(15);
    expect(r.left).toBe(65 * S);
    expect(r.state.paused).toBe(true);
  });

  it("running out ends the rest on the next set, with a cue", () => {
    const r = inRest();
    r.at(61).tick();
    expect(r.state).toMatchObject({ phase: "idle", stepIndex: 4 });
    expect(r.effects.some((e) => e.type === "cue" && e.kind === "rest-end")).toBe(true);
  });

  it("Skip ends the rest at once", () => {
    const r = inRest();
    r.at(5).skipRest();
    expect(r.state).toMatchObject({ phase: "idle", stepIndex: 4 });
  });
});

describe("supersets: A B A B A B", () => {
  it("moves to the other exercise with no rest, rests after each round", () => {
    const r = new Run({ ...cfg, supersetRestSec: 0 });
    r.jump(9);
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      order.push(`${r.queue[r.state.stepIndex].exerciseIndex}r${r.queue[r.state.stepIndex].round}`);
      r.at(i * 10).start().complete();
      if (i < 5) {
        const expectRest = i % 2 === 1;
        expect(r.state.phase, `after step ${i}`).toBe(expectRest ? "rest" : "idle");
        if (expectRest) r.skipRest();
      }
    }
    expect(order).toEqual(["5r1", "6r1", "5r2", "6r2", "5r3", "6r3"]);
    // the last round ends, as always, with the normal rest before the next section
    expect(r.state).toMatchObject({ phase: "rest", stepIndex: 15 });
  });

  it("uses the superset rest between its exercises when the setting is positive", () => {
    const r = new Run({ ...cfg, supersetRestSec: 20 });
    r.jump(9).start().complete();
    expect(r.state).toMatchObject({ phase: "rest", stepIndex: 10 });
    expect(r.left).toBe(20 * S);
  });
});

describe("skip, previous and jump (sets are never locked)", () => {
  it("skipping records the set as skipped, does not count it, and goes on without rest", () => {
    const r = new Run();
    r.jump(3).skip();
    expect(stepStatus(r.w, r.queue[3])).toBe("skipped");
    expect(r.logged).toBe(0);
    expect(r.state).toMatchObject({ phase: "idle", stepIndex: 4 });
  });

  it("previous goes to the step before, idle", () => {
    const r = new Run();
    r.jump(6).prev();
    expect(r.state).toMatchObject({ stepIndex: 5, phase: "idle" });
    r.jump(0).prev();
    expect(r.state.stepIndex).toBe(0);
  });

  it("previous during rest goes back to the set just done so it can be redone", () => {
    const r = new Run();
    r.jump(3).start().complete().prev();
    expect(r.state).toMatchObject({ stepIndex: 3, phase: "idle" });
  });

  it("jumping back to a done set lets you redo it, replacing the log; the rest stays logged", () => {
    const r = new Run({ ...cfg, restEnabled: false });
    r.jump(3).at(1).start().complete({ actualReps: 8, actualWeight: 30 });
    r.at(2).start().complete({ actualReps: 10, actualWeight: 30 });
    r.jump(3).at(3).start().complete({ actualReps: 12, actualWeight: 35 });
    expect(r.logged).toBe(2);
    expect(setForStep(r.w, r.queue[3])).toMatchObject({ actualReps: 12, actualWeight: 35 });
    expect(setForStep(r.w, r.queue[4])).toMatchObject({ actualReps: 10 });
  });

  it("after redoing an earlier set, play continues at the next set not yet done", () => {
    const r = new Run({ ...cfg, restEnabled: false });
    r.jump(3).start().complete().start().complete();
    r.jump(3).start().complete();
    expect(r.state.stepIndex).toBe(5);
  });

  it("jump abandons a set in progress without logging it", () => {
    const r = new Run();
    r.jump(3).start().at(10).jump(7);
    expect(r.state).toMatchObject({ stepIndex: 7, phase: "idle" });
    expect(r.logged).toBe(0);
  });

  it("jump clamps to the queue", () => {
    const r = new Run();
    expect(jumpTo(r.state, 999, r.queue).stepIndex).toBe(r.queue.length - 1);
    expect(jumpTo(r.state, -5, r.queue).stepIndex).toBe(0);
  });
});

describe("the whole owner-shaped workout", () => {
  it("plays 23 steps in order and ends on the summary state with the right counts", () => {
    const r = new Run({ ...cfg, getReadySec: 0, restEnabled: false });
    const seen: number[] = [];
    let t = 0;
    while (r.state.phase !== "done") {
      seen.push(r.state.stepIndex);
      const step = r.queue[r.state.stepIndex];
      r.at(t).start();
      if (step.kind === "timed") { t += step.targets.durationSec ?? 30; r.at(t).tick(); } else { t += 20; r.at(t).complete(); }
      expect(seen.length).toBeLessThanOrEqual(23);
    }
    expect(seen).toEqual(Array.from({ length: 23 }, (_, i) => i));
    expect(r.logged).toBe(23);
  });

  it("the last set ends in done, and previous from done reopens the last set", () => {
    const r = new Run({ ...cfg, getReadySec: 0, restEnabled: false });
    r.jump(22).start().at(100).tick();
    expect(r.state.phase).toBe("done");
    expect(r.logged).toBe(1);
    r.prev();
    expect(r.state).toMatchObject({ phase: "idle", stepIndex: 22 });
  });

  it("finishing with sets skipped ends in done too", () => {
    const r = new Run();
    r.jump(22).skip();
    expect(r.state.phase).toBe("done");
  });
});
