/**
 * The press / long-press / swipe-left logic of a list card, as a pure state machine so it can be
 * tested without a DOM. The component feeds pointer events and a timer into `step` and performs
 * the returned effects.
 */

export const LONG_PRESS_MS = 500;
/** Movement past this many px cancels a long press and decides the gesture's direction. */
export const MOVE_TOLERANCE = 8;
/** Width of the revealed action; the row snaps here. */
export const OPEN_PX = 80;
/** Past this the row may be dragged (a little rubber band beyond OPEN_PX). */
export const MAX_DRAG_PX = 104;
/** Released further left than this, the row snaps open; otherwise it closes. */
export const SNAP_PX = 40;

export type Phase = "idle" | "pressing" | "longpressed" | "swiping" | "scrolling";

export type GestureState = {
  phase: Phase;
  startX: number;
  startY: number;
  /** Where the row rests: 0 (closed) or -OPEN_PX (open). */
  base: number;
  /** Current horizontal translation (<= 0). */
  offset: number;
};

export type GestureEvent =
  | { type: "down"; x: number; y: number }
  | { type: "move"; x: number; y: number }
  | { type: "up" }
  /** The browser took the touch (scrolling) or the pointer was lost. */
  | { type: "cancel" }
  | { type: "scroll" }
  | { type: "timer" }
  | { type: "close" }
  | { type: "open" };

export type GestureEffect =
  | { type: "startTimer"; ms: number }
  | { type: "cancelTimer" }
  | { type: "longPress" }
  | { type: "vibrate"; ms: number }
  /** A press that was neither a swipe nor a long press. */
  | { type: "tap" }
  | { type: "settled"; open: boolean };

export const initialGesture = (open = false): GestureState => ({
  phase: "idle", startX: 0, startY: 0, base: open ? -OPEN_PX : 0, offset: open ? -OPEN_PX : 0,
});

type Result = { state: GestureState; effects: GestureEffect[] };

const clampDrag = (v: number) => Math.min(0, Math.max(-MAX_DRAG_PX, v));

function settle(s: GestureState): Result {
  const open = s.offset < -SNAP_PX;
  const rest = open ? -OPEN_PX : 0;
  return {
    state: { ...s, phase: "idle", base: rest, offset: rest },
    effects: [{ type: "settled", open }],
  };
}

export function step(s: GestureState, e: GestureEvent): Result {
  const none = (state: GestureState = s): Result => ({ state, effects: [] });
  switch (e.type) {
    case "down":
      if (s.phase !== "idle") return none();
      return {
        state: { ...s, phase: "pressing", startX: e.x, startY: e.y },
        effects: [{ type: "startTimer", ms: LONG_PRESS_MS }],
      };
    case "move": {
      if (s.phase === "pressing") {
        const dx = e.x - s.startX;
        const dy = e.y - s.startY;
        if (Math.hypot(dx, dy) <= MOVE_TOLERANCE) return none();
        // Intent lock: decided once, by the dominant axis of the first real movement.
        if (Math.abs(dx) > Math.abs(dy)) {
          return { state: { ...s, phase: "swiping", offset: clampDrag(s.base + dx) }, effects: [{ type: "cancelTimer" }] };
        }
        return { state: { ...s, phase: "scrolling" }, effects: [{ type: "cancelTimer" }] };
      }
      if (s.phase === "swiping") return none({ ...s, offset: clampDrag(s.base + (e.x - s.startX)) });
      return none();
    }
    case "timer":
      if (s.phase !== "pressing") return none();
      return { state: { ...s, phase: "longpressed" }, effects: [{ type: "longPress" }, { type: "vibrate", ms: 10 }] };
    case "up":
      if (s.phase === "pressing") return { state: { ...s, phase: "idle" }, effects: [{ type: "cancelTimer" }, { type: "tap" }] };
      if (s.phase === "swiping") return settle(s);
      if (s.phase === "longpressed" || s.phase === "scrolling") return none({ ...s, phase: "idle" });
      return none();
    case "cancel":
    case "scroll":
      if (s.phase === "swiping") return settle(s);
      if (s.phase === "idle") return none();
      return { state: { ...s, phase: "idle" }, effects: [{ type: "cancelTimer" }] };
    case "close":
      return none({ ...s, phase: s.phase === "swiping" ? "idle" : s.phase, base: 0, offset: 0 });
    case "open":
      return none({ ...s, base: -OPEN_PX, offset: -OPEN_PX });
  }
}
