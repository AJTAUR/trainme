import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import type { ActiveWorkout } from "@/lib/sync/types";
import { logSet, startSession, swapExercise } from "@/lib/workout/session";
import * as hooks from "@/lib/workout/timedSetHooks";
import { Runner } from "./Runner";

const lookup = {
  bench: { id: "bench", name: "Bench Press", primaryMuscles: ["chest"], imageUrls: [], mediaUrl: null },
  plank: { id: "plank", name: "Plank", primaryMuscles: ["abdominals"], imageUrls: [], mediaUrl: null },
};
const template = {
  id: "t", name: "Push",
  items: [
    { exerciseId: "bench", trackingType: "weighted_reps" as const, sets: 2, reps: 8, weight: 135, unit: "lb" as const },
    { exerciseId: "plank", trackingType: "timed" as const, sets: 1, durationSec: 30, unit: "lb" as const },
  ],
};

let latest: ActiveWorkout;
const track = (w: ActiveWorkout) => { latest = w; };
function Harness({ initial }: { initial: ActiveWorkout }) {
  const [w, setW] = useState(initial);
  return (
    <Runner
      workout={w}
      apply={(fn) => { const n = fn(w); setW(n); track(n); return n; }}
      storageFailed={false}
      wake={{ held: true, warning: null, retry: () => {} }}
      restDefaultSec={60}
      autoRest={false}
      onEnded={() => {}}
    />
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const body = String(url).includes("exerciseId=bench")
      ? [{ setNumber: 1, actualReps: 12, actualWeight: 25, unit: "lb", durationSec: null }, { setNumber: 2, actualReps: 12, actualWeight: 25, unit: "lb", durationSec: null }]
      : [];
    return new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("Runner", () => {
  it("shows every exercise on one screen with targets, last time and the screen-on indicator", async () => {
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    expect(screen.getByRole("heading", { name: "Bench Press" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Plank" })).toBeInTheDocument();
    expect(screen.getByText("Target: 2 × 8 @ 135 lb")).toBeInTheDocument();
    expect(screen.getByText("Screen stays on")).toBeInTheDocument();
    expect(await screen.findByText("Last time: 25 lb × 12, 25 lb × 12")).toBeInTheDocument();
    expect(screen.queryByText(/Rest/)).toBeNull(); // rest timer is off by default
  });

  it("Complete set logs the next set with the target values", () => {
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    fireEvent.click(screen.getByRole("button", { name: "Complete set 1" }));
    const done = latest.sets.filter((s) => s.completedAt);
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ actualReps: 8, actualWeight: 135 });
    expect(screen.getByRole("button", { name: "Complete set 2" })).toBeInTheDocument();
  });

  it("a timed set counts down, calls the push hook points and auto-completes with the target duration", async () => {
    const started = vi.spyOn(hooks, "onTimedSetStarted");
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    fireEvent.click(screen.getByRole("button", { name: "Start set 1" }));
    expect(started).toHaveBeenCalledWith(expect.any(String), expect.any(Number), expect.any(String));
    expect(screen.getByLabelText("Time left, set 1")).toHaveTextContent("0:30");
    await act(async () => { vi.advanceTimersByTime(31_000); });
    vi.useRealTimers();
    await waitFor(() => expect(latest.sets.find((s) => s.completedAt && s.durationSec !== null)?.durationSec).toBe(30));
  });

  it("shows the rest timer after a set only when auto-rest is enabled; the wake warning is a tap target", () => {
    const retry = vi.fn();
    const w = startSession(template, lookup, new Date(), "UTC");
    render(<Harness initial={w} />);
    fireEvent.click(screen.getByRole("button", { name: "Complete set 1" }));
    expect(screen.queryByLabelText("Rest timer")).toBeNull();
    cleanup();
    function WithRest() {
      const [x, setX] = useState(w);
      return <Runner workout={x} apply={(fn) => { const n = fn(x); setX(n); return n; }} storageFailed={false} wake={{ held: false, warning: "Screen may lock during your workout", retry }} restDefaultSec={60} autoRest onEnded={() => {}} />;
    }
    render(<WithRest />);
    fireEvent.click(screen.getByRole("button", { name: "Complete set 1" }));
    expect(screen.getByLabelText("Rest timer")).toHaveTextContent("1:00");
    expect(screen.getByRole("button", { name: "+15s" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Tap to keep screen on/ }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("after swapping an exercise with done sets, shows the original compactly and the replacement as the live card", () => {
    let w = startSession(template, lookup, new Date(), "UTC");
    w = logSet(w, w.exercises[0].id, {}, new Date());
    w = swapExercise(w, 0, { id: "db_bench", name: "Dumbbell Bench", primaryMuscles: ["chest"], imageUrls: [], mediaUrl: null }, new Date());
    render(<Harness initial={w} />);
    expect(screen.getByText("Bench Press — 1 set done")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Bench Press" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Dumbbell Bench" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Complete set 1" })).toBeInTheDocument();
  });

  it("Undo on a completed set un-logs it", () => {
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    fireEvent.click(screen.getByRole("button", { name: "Complete set 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo set 1" }));
    expect(latest.sets.filter((s) => s.completedAt)).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Complete set 1" })).toBeInTheDocument();
  });
});
