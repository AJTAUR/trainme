import { describe, expect, it } from "vitest";
import {
  LONG_PRESS_MS, MAX_DRAG_PX, MOVE_TOLERANCE, OPEN_PX, initialGesture, step, type GestureEvent, type GestureState,
} from "./gestures";

function run(events: GestureEvent[], from: GestureState = initialGesture()) {
  let state = from;
  const effects: string[] = [];
  for (const e of events) {
    const r = step(state, e);
    state = r.state;
    effects.push(...r.effects.map((x) => x.type + ("open" in x ? `:${x.open}` : "")));
  }
  return { state, effects };
}

describe("long press", () => {
  it("starts a 500 ms timer on press", () => {
    const r = step(initialGesture(), { type: "down", x: 10, y: 10 });
    expect(r.state.phase).toBe("pressing");
    expect(r.effects).toEqual([{ type: "startTimer", ms: LONG_PRESS_MS }]);
    expect(LONG_PRESS_MS).toBe(500);
  });

  it("fires long press with a light haptic when the timer elapses", () => {
    const { state, effects } = run([{ type: "down", x: 0, y: 0 }, { type: "timer" }]);
    expect(state.phase).toBe("longpressed");
    expect(effects).toEqual(["startTimer", "longPress", "vibrate"]);
  });

  it("releasing after a long press is not a tap", () => {
    const { effects, state } = run([{ type: "down", x: 0, y: 0 }, { type: "timer" }, { type: "up" }]);
    expect(effects).not.toContain("tap");
    expect(state.phase).toBe("idle");
  });

  it("small jitter (<= 8px) keeps the timer", () => {
    const { effects, state } = run([{ type: "down", x: 0, y: 0 }, { type: "move", x: MOVE_TOLERANCE, y: 0 }, { type: "timer" }]);
    expect(effects).toContain("longPress");
    expect(state.phase).toBe("longpressed");
  });

  it("moving more than 8px cancels the timer; a late timer does nothing", () => {
    const { effects, state } = run([{ type: "down", x: 0, y: 0 }, { type: "move", x: 0, y: 9 }, { type: "timer" }]);
    expect(effects).toEqual(["startTimer", "cancelTimer"]);
    expect(state.phase).toBe("scrolling");
  });

  it("a scroll or a cancelled pointer cancels the press", () => {
    for (const type of ["scroll", "cancel"] as const) {
      const { effects, state } = run([{ type: "down", x: 0, y: 0 }, { type }, { type: "timer" }]);
      expect(effects).toEqual(["startTimer", "cancelTimer"]);
      expect(state.phase).toBe("idle");
    }
  });

  it("a quick press and release is a tap", () => {
    expect(run([{ type: "down", x: 0, y: 0 }, { type: "up" }]).effects).toEqual(["startTimer", "cancelTimer", "tap"]);
  });
});

describe("swipe", () => {
  it("locks to horizontal when x dominates and follows the finger leftwards", () => {
    const { state, effects } = run([{ type: "down", x: 200, y: 100 }, { type: "move", x: 150, y: 104 }]);
    expect(state.phase).toBe("swiping");
    expect(state.offset).toBe(-50);
    expect(effects).toEqual(["startTimer", "cancelTimer"]);
  });

  it("locks to vertical when y dominates: scrolling never moves the row", () => {
    const { state } = run([{ type: "down", x: 200, y: 100 }, { type: "move", x: 190, y: 140 }, { type: "move", x: 100, y: 150 }]);
    expect(state.phase).toBe("scrolling");
    expect(state.offset).toBe(0);
  });

  it("never moves right of closed and rubber-bands at the limit", () => {
    expect(run([{ type: "down", x: 100, y: 0 }, { type: "move", x: 140, y: 0 }]).state.offset).toBe(0);
    expect(run([{ type: "down", x: 300, y: 0 }, { type: "move", x: 100, y: 0 }]).state.offset).toBe(-MAX_DRAG_PX);
  });

  it("snaps open past the threshold and reports it", () => {
    const { state, effects } = run([{ type: "down", x: 300, y: 0 }, { type: "move", x: 240, y: 0 }, { type: "up" }]);
    expect(state.offset).toBe(-OPEN_PX);
    expect(state.base).toBe(-OPEN_PX);
    expect(effects.at(-1)).toBe("settled:true");
  });

  it("snaps back closed when released before the threshold", () => {
    const { state, effects } = run([{ type: "down", x: 300, y: 0 }, { type: "move", x: 270, y: 0 }, { type: "up" }]);
    expect(state.offset).toBe(0);
    expect(effects.at(-1)).toBe("settled:false");
  });

  it("an open row closes when swiped back, and stays open for a small nudge", () => {
    const open = initialGesture(true);
    expect(run([{ type: "down", x: 100, y: 0 }, { type: "move", x: 160, y: 0 }, { type: "up" }], open).state.offset).toBe(0);
    expect(run([{ type: "down", x: 100, y: 0 }, { type: "move", x: 110, y: 0 }, { type: "up" }], open).state.offset).toBe(-OPEN_PX);
  });

  it("a cancelled swipe still settles", () => {
    const { state } = run([{ type: "down", x: 300, y: 0 }, { type: "move", x: 200, y: 0 }, { type: "cancel" }]);
    expect(state.offset).toBe(-OPEN_PX);
  });

  it("close and open events set the resting position", () => {
    expect(step(initialGesture(true), { type: "close" }).state.offset).toBe(0);
    expect(step(initialGesture(), { type: "open" }).state.offset).toBe(-OPEN_PX);
  });

  it("a long press cannot start once the swipe began", () => {
    const { effects } = run([{ type: "down", x: 300, y: 0 }, { type: "move", x: 250, y: 0 }, { type: "timer" }]);
    expect(effects).not.toContain("longPress");
  });
});
