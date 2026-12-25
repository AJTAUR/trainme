import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import type { ActiveWorkout } from "@/lib/sync/types";
import { logSet, startSession, swapExercise } from "@/lib/workout/session";
import * as hooks from "@/lib/workout/timedSetHooks";
import * as beepMod from "@/lib/workout/beep";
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

const savedTemplate = { id: "t", name: "Push", items: template.items };
let putBodies: unknown[] = [];
let putStatus = 200;

beforeEach(() => {
  localStorage.clear();
  putBodies = [];
  putStatus = 200;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).startsWith("/api/exercises")) {
      return Response.json([{ id: "db_bench", name: "Dumbbell Bench", primaryMuscles: ["chest"], equipment: "dumbbell", imageUrls: [], mediaUrl: null }]);
    }
    if (String(url) === "/api/templates/t" && init?.method === "PUT") {
      putBodies.push(JSON.parse(String(init.body)));
      return putStatus === 200 ? Response.json(savedTemplate) : Response.json({ error: "boom" }, { status: putStatus });
    }
    if (String(url) === "/api/templates") return Response.json([savedTemplate]);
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

  it("swap: the tracking type defaults to the old one and can be changed (plank -> weighted lift gets reps/weight)", async () => {
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Swap" })[1]); // Plank
    const group = screen.getByRole("group", { name: "Track as" });
    expect(within(group).getByRole("button", { name: "Timed" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(group).getByRole("button", { name: "Weighted" }));
    fireEvent.click(await screen.findByRole("button", { name: /Dumbbell Bench/ }));
    const row = latest.exercises.find((e) => e.position === 1)!;
    expect(row).toMatchObject({ trackingType: "weighted_reps", snapshot: { exerciseId: "db_bench" } });
    expect(latest.sets.filter((x) => x.sessionExerciseId === row.id)[0]).toMatchObject({ targetReps: 10, targetWeight: 0 });
    expect(screen.getByRole("heading", { name: "Dumbbell Bench" })).toBeInTheDocument();
    expect(putBodies).toHaveLength(0); // saved workout untouched by default
  });

  it("swap with 'Also change this exercise in my saved workout' PUTs the template with only that item replaced", async () => {
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Swap" })[0]); // Bench
    const box = screen.getByRole("checkbox", { name: "Also change this exercise in my saved workout" });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    fireEvent.click(await screen.findByRole("button", { name: /Dumbbell Bench/ }));
    await waitFor(() => expect(putBodies).toHaveLength(1));
    expect(putBodies[0]).toEqual({ name: "Push", items: [{ ...template.items[0], exerciseId: "db_bench" }, template.items[1]] });
    expect(await screen.findByText("Saved workout updated.")).toBeInTheDocument();
  });

  it("a failed saved-workout update shows an error but the swap stays", async () => {
    putStatus = 500;
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Swap" })[0]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Also change this exercise in my saved workout" }));
    fireEvent.click(await screen.findByRole("button", { name: /Dumbbell Bench/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Saved workout not updated/);
    expect(latest.exercises.find((e) => e.position === 0)!.snapshot.exerciseId).toBe("db_bench");
  });

  it("Finish during a running timed set cancels its push and forgets the stored countdown", () => {
    const cancelled = vi.spyOn(hooks, "onTimedSetCancelled");
    const w = startSession(template, lookup, new Date(), "UTC");
    render(<Harness initial={w} />);
    fireEvent.click(screen.getByRole("button", { name: "Start set 1" }));
    expect(localStorage.getItem("trainme.timedSet")).not.toBeNull();
    const plankSet = w.sets.find((x) => x.sessionExerciseId === w.exercises[1].id)!;
    cancelled.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    fireEvent.click(screen.getByRole("button", { name: "Save as abandoned" }));
    expect(latest.session.status).toBe("abandoned");
    expect(cancelled).toHaveBeenCalledWith(plankSet.id);
    expect(localStorage.getItem("trainme.timedSet")).toBeNull();
  });

  it("logging a set primes audio (inside the tap) so the rest timer can beep", () => {
    const prime = vi.spyOn(beepMod, "primeAudio");
    render(<Harness initial={startSession(template, lookup, new Date(), "UTC")} />);
    fireEvent.click(screen.getByRole("button", { name: "Complete set 1" }));
    expect(prime).toHaveBeenCalled();
  });
});

it("plays a sectioned workout in order, with every round's sets and their own targets", () => {
  const place = (section: string, sectionPosition: number, sectionRepeats: number) => ({ section, sectionPosition, sectionRepeats });
  const sectioned = { id: "t", name: "Test Mix", items: [
    { exerciseId: "plank", trackingType: "bodyweight_reps" as const, sets: 1, reps: 5, unit: "lb" as const, ...place("Warm-up", 0, 1) },
    { exerciseId: "bench", trackingType: "weighted_reps" as const, sets: 2, reps: 10, weight: 50, unit: "lb" as const, note: "Slow", ...place("Superset", 1, 2),
      setsDetail: [{ reps: 10, weight: 50, unit: "lb" as const }, { reps: 8, weight: 60, unit: "lb" as const }] },
  ] };
  render(<Harness initial={startSession(sectioned, lookup, new Date(), "UTC")} />);
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Plank", "Bench Press"]);
  const bench = () => screen.getByRole("heading", { name: "Bench Press" }).closest("section")!;
  for (let n = 1; n <= 4; n++) fireEvent.click(within(bench()).getByRole("button", { name: `Complete set ${n}` }));
  expect(latest.sets.filter((s) => s.completedAt).map((s) => [s.setNumber, s.actualReps, s.actualWeight])).toEqual([[1, 10, 50], [2, 8, 60], [3, 10, 50], [4, 8, 60]]);
});
