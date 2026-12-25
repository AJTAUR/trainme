import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useCallback, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActiveWorkout } from "@/lib/sync/types";
import { ownerWorkout } from "@/lib/workout/ownerShape.fixture";
import { DEFAULT_PLAYER_SETTINGS, type PlayerSettings } from "@/lib/workout/player";
import { playQueueOf, setForStep, stepStatus } from "@/lib/workout/playSession";
import { loggedSetCount } from "@/lib/workout/session";

const started = vi.fn();
const cancelled = vi.fn();
vi.mock("@/lib/workout/timedSetHooks", () => ({
  onTimedSetStarted: (...a: unknown[]) => started(...a),
  onTimedSetCancelled: (...a: unknown[]) => cancelled(...a),
}));
const cue = vi.fn();
vi.mock("@/lib/workout/beep", () => ({ beep: (...a: unknown[]) => cue(...a), primeAudio: vi.fn() }));

import { Player } from "./Player";

const T0 = Date.parse("2026-12-25T10:00:00.000Z");
const cfg: PlayerSettings = { ...DEFAULT_PLAYER_SETTINGS, getReadySec: 5, restSec: 60, haptics: false };
const latest: { w: ActiveWorkout } = { w: ownerWorkout(new Date(T0)) };
const ended = vi.fn();

function Harness({ initial, settings = cfg }: { initial: ActiveWorkout; settings?: PlayerSettings }) {
  const [w, setW] = useState(initial);
  const ref = useRef(initial);
  const apply = useCallback((fn: (w: ActiveWorkout) => ActiveWorkout) => {
    const next = fn(ref.current);
    if (next !== ref.current) { ref.current = next; latest.w = next; setW(next); }
    return next;
  }, []);
  return (
    <Player
      workout={w} apply={apply} storageFailed={false} unit="lb" settings={settings} onSettings={() => {}} onRestSec={() => {}}
      wake={{ held: true, warning: null, retry: () => {}, activate: () => {} }} onEnded={(x) => ended(x)}
    />
  );
}

const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (name: string | RegExp) => act(() => { fireEvent.click(screen.getByRole("button", { name })); });
const header = () => screen.getByTestId("player-header");
const timer = () => screen.getByTestId("player-timer").textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(T0);
  latest.w = ownerWorkout(new Date(T0));
  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]")));
  localStorage.clear();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); started.mockReset(); cancelled.mockReset(); cue.mockReset(); ended.mockReset(); });

describe("Player: a timed set", () => {
  it("Press start -> Get ready -> Work -> auto-completes at 0 with a beep -> Rest", () => {
    render(<Harness initial={latest.w} />);
    expect(header()).toHaveTextContent("Press start");
    expect(header()).toHaveTextContent("Set 1/1");
    expect(screen.getByRole("heading", { name: "Slow March" })).toBeInTheDocument();
    expect(timer()).toBe("0:30");
    click("Start Set");
    expect(header()).toHaveTextContent("Get ready");
    expect(timer()).toBe("0:05");
    advance(5000);
    expect(header()).toHaveTextContent("Work");
    expect(timer()).toBe("0:30");
    expect(started).toHaveBeenCalledTimes(1);
    expect(started.mock.calls[0][1]).toBe(T0 + 35_000);
    advance(20_000);
    expect(timer()).toBe("0:10");
    advance(10_000);
    expect(header()).toHaveTextContent("Rest");
    expect(screen.getByRole("region", { name: "Up next" })).toHaveTextContent("Arm Circles");
    expect(loggedSetCount(latest.w)).toBe(1);
    expect(cue).toHaveBeenCalled(); // beeps: 10 s warning, end
    expect(cancelled).toHaveBeenCalled(); // visible: the beep was the alert, the lock-screen push is cancelled
  });

  it("pause freezes the countdown (and the workout clock); resume carries on exactly", () => {
    render(<Harness initial={latest.w} settings={{ ...cfg, getReadySec: 0 }} />);
    click("Start Set");
    advance(10_000);
    click("Pause");
    expect(header()).toHaveTextContent("Paused");
    expect(latest.w.session.status).toBe("paused");
    advance(120_000);
    expect(timer()).toBe("0:20");
    expect(cancelled).toHaveBeenCalled();
    click("Resume");
    expect(latest.w.session.status).toBe("active");
    expect(latest.w.session.pausedMs).toBe(120_000);
    advance(19_000);
    expect(header()).toHaveTextContent("Work");
    advance(1_000);
    expect(header()).toHaveTextContent("Rest");
  });

  it("reload mid-set resumes the same step with the clock still right", () => {
    const first = render(<Harness initial={latest.w} settings={{ ...cfg, getReadySec: 0 }} />);
    click("Start Set");
    advance(8_000);
    const saved = JSON.parse(JSON.stringify(latest.w)) as ActiveWorkout;
    first.unmount();
    advance(5_000); // the app was closed for 5 s
    render(<Harness initial={saved} settings={{ ...cfg, getReadySec: 0 }} />);
    expect(header()).toHaveTextContent("Work");
    expect(timer()).toBe("0:17");
  });

  it("reload after the set ended while away lands on the rest of the next set, set logged at its real time", () => {
    const first = render(<Harness initial={latest.w} settings={{ ...cfg, getReadySec: 0 }} />);
    click("Start Set");
    advance(1_000);
    const saved = JSON.parse(JSON.stringify(latest.w)) as ActiveWorkout;
    first.unmount();
    advance(50_000);
    render(<Harness initial={saved} settings={{ ...cfg, getReadySec: 0 }} />);
    expect(header()).toHaveTextContent("Rest");
    expect(timer()).toBe("0:39");
    expect(setForStep(latest.w, playQueueOf(latest.w)[0])!.completedAt).toBe(new Date(T0 + 30_000).toISOString());
  });
});

describe("Player: a reps set", () => {
  const jumpTo = (row: RegExp) => {
    click("Outline");
    const dialog = screen.getByRole("dialog", { name: "Outline" });
    act(() => { fireEvent.click(within(dialog).getAllByRole("button", { name: row })[0]); });
  };

  it("Start Set -> Complete Set opens the sheet prefilled -> Log set rests and shows what is next", () => {
    render(<Harness initial={latest.w} />);
    jumpTo(/^Chest Press Machine/);
    expect(header()).toHaveTextContent("Set 1/3");
    expect(screen.getByLabelText("10 reps with 30 lbs")).toBeInTheDocument();
    click("Start Set");
    expect(header()).toHaveTextContent("Work");
    advance(12_000);
    expect(timer()).toBe("0:12");
    click("Complete Set");
    const sheet = screen.getByRole("dialog", { name: "Complete set" });
    expect(within(sheet).getByLabelText("Reps")).toHaveValue("10");
    expect(within(sheet).getByLabelText("Weight")).toHaveValue("30");
    act(() => { fireEvent.click(within(sheet).getByRole("button", { name: "Increase Weight" })); });
    act(() => { fireEvent.click(within(sheet).getByRole("button", { name: "Log set" })); });
    expect(header()).toHaveTextContent("Rest");
    const row = setForStep(latest.w, playQueueOf(latest.w)[3])!;
    expect(row).toMatchObject({ actualReps: 10, actualWeight: 35 });
    expect(screen.getByRole("region", { name: "Up next" })).toHaveTextContent("Chest Press Machine");
    click("Skip Rest");
    expect(header()).toHaveTextContent("Press start");
    expect(header()).toHaveTextContent("Set 2/3");
  });

  it("rest +15 / -15 and the countdown", () => {
    render(<Harness initial={latest.w} />);
    jumpTo(/^Chest Press Machine/);
    click("Start Set");
    click("Complete Set");
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Log set" })); });
    expect(timer()).toBe("1:00");
    click("Add 15 seconds");
    expect(timer()).toBe("1:15");
    advance(10_000);
    click("Subtract 15 seconds");
    expect(timer()).toBe("0:50");
    advance(50_000);
    expect(header()).toHaveTextContent("Press start");
  });

  it("the Swap pill is there before a set starts and gone while it runs", () => {
    render(<Harness initial={latest.w} />);
    jumpTo(/^Chest Press Machine/);
    expect(screen.getByRole("button", { name: "Swap" })).toBeInTheDocument();
    click("Start Set");
    expect(screen.queryByRole("button", { name: "Swap" })).toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
});

describe("Player: supersets and the outline", () => {
  it("a repeating section shows the round and set in the header", () => {
    render(<Harness initial={latest.w} />);
    click("Outline");
    const dialog = screen.getByRole("dialog", { name: "Outline" });
    act(() => { fireEvent.click(within(dialog).getAllByRole("button", { name: /^Cable Curl/ })[0]); });
    expect(header()).toHaveTextContent("1/3");
    expect(header()).toHaveTextContent("Set 1/1");
    expect(within(header()).getByLabelText("Round 1/3, Set 1/1")).toBeInTheDocument();
  });

  it("plays A B A B A B: no rest between the two, rest after each round", () => {
    render(<Harness initial={latest.w} settings={{ ...cfg, restSec: 30 }} />);
    click("Outline");
    act(() => { fireEvent.click(within(screen.getByRole("dialog", { name: "Outline" })).getAllByRole("button", { name: /^Cable Curl/ })[0]); });
    const names: string[] = [];
    for (let i = 0; i < 4; i++) {
      names.push(screen.getByRole("heading", { level: 2 }).textContent!);
      click("Start Set");
      click("Complete Set");
      act(() => { fireEvent.click(screen.getByRole("button", { name: "Log set" })); });
      if (header().textContent?.includes("Rest")) click("Skip Rest");
    }
    expect(names).toEqual(["Cable Curl", "Pushdown", "Cable Curl", "Pushdown"]);
  });

  it("tapping any row jumps there, a done set can be redone, and the other sets stay logged", () => {
    render(<Harness initial={latest.w} settings={{ ...cfg, restEnabled: false }} />);
    click("Outline");
    act(() => { fireEvent.click(within(screen.getByRole("dialog", { name: "Outline" })).getAllByRole("button", { name: /^Chest Press Machine/ })[0]); });
    for (let i = 0; i < 2; i++) { click("Start Set"); click("Complete Set"); act(() => { fireEvent.click(screen.getByRole("button", { name: "Log set" })); }); }
    expect(loggedSetCount(latest.w)).toBe(2);
    click("Outline");
    act(() => { fireEvent.click(within(screen.getByRole("dialog", { name: "Outline" })).getByRole("button", { name: /^Set 1, done/ })); });
    expect(header()).toHaveTextContent("Set 1/3");
    click("Start Set");
    click("Complete Set");
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Increase Reps" })); });
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Log set" })); });
    const q = playQueueOf(latest.w);
    expect(setForStep(latest.w, q[3])).toMatchObject({ actualReps: 11 });
    expect(loggedSetCount(latest.w)).toBe(2);
    expect(stepStatus(latest.w, q[4])).toBe("done");
    expect(header()).toHaveTextContent("Set 3/3");
  });

  it("Edit changes this workout's sets and shows in the target line", () => {
    render(<Harness initial={latest.w} />);
    click("Outline");
    act(() => { fireEvent.click(within(screen.getByRole("dialog", { name: "Outline" })).getAllByRole("button", { name: /^Chest Press Machine/ })[0]); });
    click("Edit");
    const sheet = screen.getByRole("dialog", { name: "Edit Chest Press Machine" });
    act(() => { fireEvent.click(within(sheet).getByRole("button", { name: "Increase Reps, set 1" })); });
    act(() => { fireEvent.click(within(sheet).getByRole("button", { name: "Apply" })); });
    expect(screen.getByLabelText("11 reps with 30 lbs")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Player: skip, previous, favorite, quit, finish", () => {
  it("skip records the set as skipped (not completed) and moves on", () => {
    render(<Harness initial={latest.w} />);
    click("More controls");
    click("Skip set");
    expect(stepStatus(latest.w, playQueueOf(latest.w)[0])).toBe("skipped");
    expect(loggedSetCount(latest.w)).toBe(0);
    expect(screen.getByRole("heading", { name: "Arm Circles" })).toBeInTheDocument();
    click("Previous step");
    expect(screen.getByRole("heading", { name: "Slow March" })).toBeInTheDocument();
  });

  it("the heart toggles and is remembered", () => {
    render(<Harness initial={latest.w} />);
    const heart = screen.getByRole("button", { name: "Add to favorites" });
    act(() => { fireEvent.click(heart); });
    expect(screen.getByRole("button", { name: "Remove from favorites" })).toHaveAttribute("aria-pressed", "true");
    expect(JSON.parse(localStorage.getItem("trainme.favorites")!)).toEqual(["ex0"]);
  });

  it("quit: Resume keeps going; Save & exit saves a workout with sets as completed", () => {
    render(<Harness initial={latest.w} settings={{ ...cfg, getReadySec: 0 }} />);
    click("Start Set");
    advance(30_000); // set done -> rest
    click("Quit workout");
    expect(screen.getByRole("dialog", { name: "Leave this workout?" })).toBeInTheDocument();
    click("Resume");
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Quit workout");
    click(/Save & exit/);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(latest.w.session.status).toBe("completed");
    expect(latest.w.session.endedAt).not.toBeNull();
  });

  it("quit: Discard abandons", () => {
    render(<Harness initial={latest.w} />);
    click("Quit workout");
    click(/Discard/);
    expect(latest.w.session.status).toBe("abandoned");
  });

  it("the last set shows the summary; Finish saves it with the note", () => {
    const w = latest.w;
    const q = playQueueOf(w);
    render(<Harness initial={w} settings={{ ...cfg, getReadySec: 0, restEnabled: false }} />);
    click("Outline");
    act(() => { fireEvent.click(within(screen.getByRole("dialog", { name: "Outline" })).getAllByRole("button", { name: /^Leg Raise/ }).at(-1)!); });
    // jump to the very last step
    expect(q[22].exerciseIndex).toBe(10);
    click("Outline");
    const sets = within(screen.getByRole("dialog", { name: "Outline" })).getAllByRole("button", { name: /^Bird Dog/ });
    act(() => { fireEvent.click(sets.at(-1)!); });
    click("Start Set");
    advance(20_000);
    expect(header()).toHaveTextContent("Done");
    expect(screen.getByRole("heading", { name: "Workout complete" })).toBeInTheDocument();
    click("Add note");
    act(() => { fireEvent.change(screen.getByLabelText("Workout note"), { target: { value: "Good one" } }); });
    click("Finish");
    expect(latest.w.session.status).toBe("completed");
    expect(latest.w.sets.find((s) => s.note === "Good one")).toBeTruthy();
    expect(ended).toHaveBeenCalledTimes(1);
  });
});

describe("Player: swap and settings", () => {
  const swapTo = { id: "swapped", name: "Goblet Squat", primaryMuscles: ["quadriceps"], equipment: "dumbbell", imageUrls: [], mediaUrl: null };

  it("Swap replaces the exercise for this workout: done sets stay on the old one, the rest follow the new one", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.startsWith("/api/exercises?") ? Response.json([swapTo]) : Response.json([]))));
    vi.useRealTimers();
    render(<Harness initial={latest.w} />);
    click("Outline");
    act(() => { fireEvent.click(within(screen.getByRole("dialog", { name: "Outline" })).getAllByRole("button", { name: /^Chest Press Machine/ })[0]); });
    // one set done on the original exercise
    click("Start Set");
    click("Complete Set");
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Log set" })); });
    click("Skip Rest");
    click("Swap");
    const picker = screen.getByRole("dialog", { name: /Swap Chest Press Machine/ });
    const pick = await within(picker).findByRole("button", { name: /Goblet Squat/ });
    act(() => { fireEvent.click(pick); });
    expect(screen.getByRole("heading", { name: "Goblet Squat" })).toBeInTheDocument();
    const q = playQueueOf(latest.w);
    expect(q).toHaveLength(23);
    expect(q[3].exerciseId).toBe("ex3");
    expect(stepStatus(latest.w, q[3])).toBe("done");
    expect(q[4].exerciseId).toBe("swapped");
    expect(latest.w.sets.filter((x) => x.completedAt !== null && latest.w.exercises.find((e) => e.id === x.sessionExerciseId)!.snapshot.name === "Chest Press Machine")).toHaveLength(1);
  });

  it("player settings sheet: the 10-second warning off means no warning beep", () => {
    render(<Harness initial={latest.w} settings={{ ...cfg, getReadySec: 0, warnAtTen: false }} />);
    click("Start Set");
    advance(25_000);
    expect(cue).not.toHaveBeenCalled();
  });

  it("the settings sheet opens from the second row and saves what is changed on this phone", () => {
    render(<Harness initial={latest.w} />);
    click("More controls");
    click("Player settings");
    const dialog = screen.getByRole("dialog", { name: "Player settings" });
    act(() => { fireEvent.click(within(dialog).getByRole("switch", { name: /Auto-end timed sets/ })); });
    expect(JSON.parse(localStorage.getItem("trainme.player")!)).toMatchObject({ autoEndTimed: false });
  });

  it("notes: saves a note on the current set", () => {
    render(<Harness initial={latest.w} />);
    click("More controls");
    click("Notes");
    act(() => { fireEvent.change(screen.getByLabelText(/Your note for set 1/), { target: { value: "easy" } }); });
    act(() => { fireEvent.click(screen.getByRole("button", { name: "Save note" })); });
    expect(setForStep(latest.w, playQueueOf(latest.w)[0])!.note).toBe("easy");
  });

  it("Info opens with the muscles of the exercise", () => {
    render(<Harness initial={latest.w} />);
    click("More controls");
    click("Exercise info");
    expect(screen.getByRole("dialog", { name: /Slow March: info/ })).toBeInTheDocument();
    expect(screen.getByTestId("body-map")).toBeInTheDocument();
  });

  it("the history icon opens the last results", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ setNumber: 1, actualReps: 9, actualWeight: 25, unit: "lb", durationSec: null }])));
    vi.useRealTimers();
    render(<Harness initial={latest.w} />);
    click("Last results");
    expect(await screen.findByText("9 reps with 25 lbs")).toBeInTheDocument();
  });
});
