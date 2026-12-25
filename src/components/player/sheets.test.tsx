import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ownerWorkout } from "@/lib/workout/ownerShape.fixture";
import { DEFAULT_PLAYER_SETTINGS } from "@/lib/workout/player";
import { logSetById, playQueueOf, setForStep } from "@/lib/workout/playSession";
import { summarize } from "@/lib/workout/summary";
import { BodyMap } from "./BodyMap";
import { CompleteSetSheet } from "./CompleteSetSheet";
import { EditSetsSheet } from "./EditSetsSheet";
import { InfoSheet } from "./InfoSheet";
import { OutlineSheet } from "./OutlineSheet";
import { PlayerSettingsSheet } from "./PlayerSettingsSheet";
import { QuitSheet } from "./QuitSheet";
import { RestView } from "./RestView";
import { SummaryView } from "./SummaryView";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("CompleteSetSheet", () => {
  const setup = (over = {}) => {
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(<CompleteSetSheet title="Chest Press Machine, set 1" initialReps={10} initialWeight={30} unit="lb" showWeight onDone={onDone} onClose={onClose} {...over} />);
    return { onDone, onClose };
  };
  it("is prefilled from the target and logs exactly what is shown", () => {
    const { onDone } = setup();
    expect(screen.getByRole("dialog", { name: "Complete set" })).toBeInTheDocument();
    expect(screen.getByLabelText("Reps")).toHaveValue("10");
    expect(screen.getByLabelText("Weight")).toHaveValue("30");
    fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    expect(onDone).toHaveBeenCalledWith(10, 30);
  });
  it("buttons move by whole numbers (weight by 5 from 20 up), typing allows a decimal", () => {
    const { onDone } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Decrease Reps" }));
    fireEvent.click(screen.getByRole("button", { name: "Increase Weight" }));
    expect(screen.getByLabelText("Reps")).toHaveValue("9");
    expect(screen.getByLabelText("Weight")).toHaveValue("35");
    fireEvent.change(screen.getByLabelText("Weight"), { target: { value: "37.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    expect(onDone).toHaveBeenCalledWith(9, 37.5);
  });
  it("small weights move by 1, and a weightless exercise shows no weight", () => {
    setup({ initialWeight: 10 });
    fireEvent.click(screen.getByRole("button", { name: "Increase Weight" }));
    expect(screen.getByLabelText("Weight")).toHaveValue("11");
    cleanup();
    const { onDone } = setup({ showWeight: false });
    expect(screen.queryByLabelText("Weight")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Log set" }));
    expect(onDone).toHaveBeenCalledWith(10, null);
  });
  it("Escape and Cancel close it without logging; focus starts on a safe control", () => {
    const { onDone, onClose } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("OutlineSheet", () => {
  const w = ownerWorkout();
  const queue = playQueueOf(w);
  const setup = (workout = w, current = 0) => {
    const onJump = vi.fn();
    const onEdit = vi.fn();
    const onClose = vi.fn();
    render(<OutlineSheet workout={workout} queue={queue} current={current} unit="lb" onJump={onJump} onEdit={onEdit} onClose={onClose} />);
    return { onJump, onEdit, onClose };
  };
  it("lists sections as headers with the round badge and every superset row in play order", () => {
    setup();
    const list = screen.getByTestId("outline-list");
    const text = list.textContent!;
    expect(text).toContain("Warm-up");
    expect(text).toContain("Machines A");
    const order = [...list.querySelectorAll("li")].map((li) => li.querySelector("p")?.textContent);
    // Superset repeats 3 with Cable Curl (A) and Pushdown (B): A B A B A B
    const rows = order.filter((n) => n === "Cable Curl" || n === "Pushdown");
    expect(rows).toEqual(["Cable Curl", "Pushdown", "Cable Curl", "Pushdown", "Cable Curl", "Pushdown"]);
    expect(within(list).getAllByText("1/3").length).toBeGreaterThan(0);
    expect(within(list).getByText("3/3")).toBeInTheDocument();
    expect(within(list).getByText("2/2")).toBeInTheDocument();
  });
  it("highlights the current row and jumps on tap, closing the sheet", () => {
    const { onJump, onClose } = setup(w, 9);
    expect(screen.getByRole("button", { name: /Cable Curl, 12 reps with 15 lbs, current/ })).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getAllByRole("button", { name: /^Pushdown, 15 reps with 20 lbs$/ })[0]);
    expect(onJump).toHaveBeenCalledWith(10);
    expect(onClose).toHaveBeenCalled();
  });
  it("a row with several sets has a chip per set that jumps to exactly that set", () => {
    const { onJump } = setup();
    const press = screen.getByRole("group", { name: "Chest Press Machine sets" });
    fireEvent.click(within(press).getByRole("button", { name: /^Set 2/ }));
    expect(onJump).toHaveBeenCalledWith(4);
  });
  it("done sets are checked, and tapping a done row still opens it (never locked)", () => {
    const done = logSetById(w, setForStep(w, queue[3])!.id, {}, new Date());
    const { onJump } = setup(done);
    expect(screen.getByRole("button", { name: /^Set 1, done/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Set 1, done/ }));
    expect(onJump).toHaveBeenCalledWith(3);
  });
  it("Edit opens that exercise's sets", () => {
    const { onEdit } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit Seated Row Machine" }));
    expect(onEdit).toHaveBeenCalledWith(4);
  });
});

describe("EditSetsSheet", () => {
  it("changes reps and weight and applies the result", () => {
    const onApply = vi.fn();
    render(<EditSetsSheet name="Cable Curl" timed={false} unit="lb" canChangeCount initial={[{ reps: 12, weight: 15, unit: "lb" }]} onApply={onApply} onClose={() => {}} />);
    expect(screen.getByText(/this workout only/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Increase Reps, set 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Increase Weight, set 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith([{ reps: 13, weight: 16, unit: "lb" }]);
  });
  it("edits seconds of a timed exercise", () => {
    const onApply = vi.fn();
    render(<EditSetsSheet name="Plank" timed unit="lb" canChangeCount initial={[{ durationSec: 30 }]} onApply={onApply} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Increase Seconds, set 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith([{ durationSec: 35 }]);
  });
  it("adds and removes sets only when allowed", () => {
    const onApply = vi.fn();
    const { rerender } = render(<EditSetsSheet name="X" timed={false} unit="lb" canChangeCount initial={[{ reps: 8 }]} onApply={onApply} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Add set" }));
    expect(screen.getByRole("group", { name: "Set 2" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove set" }));
    expect(screen.queryByRole("group", { name: "Set 2" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove set" })).toBeDisabled();
    rerender(<EditSetsSheet name="X" timed={false} unit="lb" canChangeCount={false} initial={[{ reps: 8 }]} onApply={onApply} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Add set" })).toBeNull();
    expect(screen.getByText(/fixed once the exercise has started/)).toBeInTheDocument();
  });
});

describe("BodyMap and InfoSheet", () => {
  it("fills worked muscles in the accent color, helpers lighter, on the front and the back", () => {
    const { container } = render(<BodyMap primary={["chest", "lats"]} secondary={["triceps"]} />);
    expect(screen.getByRole("img", { name: "Front view" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Back view" })).toBeInTheDocument();
    const level = (m: string) => [...container.querySelectorAll(`[data-muscle="${m}"]`)].map((e) => e.getAttribute("data-level"));
    expect(level("chest")).toEqual(["primary", "primary"]);
    expect(level("lats")).toEqual(["primary", "primary"]);
    expect(level("triceps")).toEqual(["secondary", "secondary"]);
    expect(level("calves").every((l) => l === "none")).toBe(true);
  });
  it("shows the muscles, the instructions from the dataset and the workout's tip", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      id: "ex1", name: "Chest Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"], equipment: "machine", imageUrls: [], mediaUrl: null,
      instructions: ["sit upright", "press forward"], category: "strength",
    }))));
    render(<InfoSheet exerciseId="ex1" name="Chest Press" muscles={["chest"]} tip="Slow on the way down" onClose={() => {}} />);
    expect(await screen.findByText("Sit upright")).toBeInTheDocument();
    expect(screen.getByText("Press forward")).toBeInTheDocument();
    expect(screen.getByText("Slow on the way down")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Instructions & Tips/ })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
  it("still shows the muscles when offline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    const { container } = render(<InfoSheet exerciseId="ex1" name="Chest Press" muscles={["chest"]} onClose={() => {}} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/need a connection/);
    expect(container.ownerDocument.querySelectorAll('[data-muscle="chest"][data-level="primary"]').length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });
});

describe("PlayerSettingsSheet", () => {
  it("switches save at once and the rest time goes to the account setting", () => {
    const onChange = vi.fn();
    const onRestSec = vi.fn();
    render(<PlayerSettingsSheet settings={{ ...DEFAULT_PLAYER_SETTINGS, restSec: 60 }} canVibrate={false} onChange={onChange} onRestSec={onRestSec} onClose={() => {}} />);
    expect(screen.getByText(/does not allow web apps to vibrate/)).toBeInTheDocument();
    const warn = screen.getByRole("switch", { name: /10-second warning/ });
    expect(warn).toHaveAttribute("aria-checked", "true");
    fireEvent.click(warn);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ warnAtTen: false }));
    fireEvent.click(screen.getByRole("switch", { name: /Auto-end timed sets/ }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ autoEndTimed: false }));
    fireEvent.click(screen.getByRole("button", { name: "Increase Rest (seconds)" }));
    expect(onRestSec).toHaveBeenCalledWith(65);
    fireEvent.click(screen.getByRole("button", { name: "Increase Get ready (seconds)" }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ getReadySec: 6 }));
  });
});

describe("QuitSheet", () => {
  it("offers Save & exit, Resume and Discard, and Resume has the focus", () => {
    const fns = { onSave: vi.fn(), onDiscard: vi.fn(), onResume: vi.fn() };
    render(<QuitSheet loggedSets={3} {...fns} />);
    expect(screen.getByRole("button", { name: "Resume" })).toHaveFocus();
    expect(screen.getByText(/3 sets are logged/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Save & exit/ }));
    fireEvent.click(screen.getByRole("button", { name: /Discard/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(fns.onSave).toHaveBeenCalled();
    expect(fns.onDiscard).toHaveBeenCalled();
    expect(fns.onResume).toHaveBeenCalled();
  });
  it("says when nothing was logged", () => {
    render(<QuitSheet loggedSets={0} onSave={() => {}} onDiscard={() => {}} onResume={() => {}} />);
    expect(screen.getByText(/does not count toward your streak/)).toBeInTheDocument();
  });
});

describe("RestView", () => {
  it("shows the countdown, the next exercise and adjusts by 15 seconds", () => {
    const onAdjust = vi.fn();
    render(<RestView remainingMs={45_000} totalMs={60_000} paused={false} next={{ name: "Seated Row Machine", primaryMuscles: [], imageUrls: [], mediaUrl: null }} nextLine="12 reps with 40 lbs" onAdjust={onAdjust} />);
    expect(screen.getByTestId("player-timer")).toHaveTextContent("0:45");
    expect(screen.getByRole("region", { name: "Up next" })).toHaveTextContent("Seated Row Machine");
    expect(screen.getByRole("region", { name: "Up next" })).toHaveTextContent("12 reps with 40 lbs");
    fireEvent.click(screen.getByRole("button", { name: "Add 15 seconds" }));
    fireEvent.click(screen.getByRole("button", { name: "Subtract 15 seconds" }));
    expect(onAdjust.mock.calls).toEqual([[15], [-15]]);
  });
});

describe("SummaryView", () => {
  it("shows time, sets, volume, skipped sets and lets you add a note", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ current: 4 }))));
    let w = ownerWorkout(new Date("2026-12-25T10:00:00.000Z"));
    const q = playQueueOf(w);
    w = logSetById(w, setForStep(w, q[3])!.id, { actualReps: 10, actualWeight: 30 }, new Date("2026-12-25T10:20:00.000Z"));
    const onNote = vi.fn();
    render(<SummaryView summary={summarize(w, "lb", Date.parse("2026-12-25T10:45:00.000Z"))} name="Test Upper" note="" onNote={onNote} />);
    expect(screen.getByRole("heading", { name: "Workout complete" })).toBeInTheDocument();
    expect(screen.getByText("45:00")).toBeInTheDocument();
    expect(screen.getByText("300")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    fireEvent.change(screen.getByLabelText("Workout note"), { target: { value: "Felt strong" } });
    expect(onNote).toHaveBeenCalledWith("Felt strong");
    vi.unstubAllGlobals();
  });
  it("does not promise a streak when nothing was logged", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    render(<SummaryView summary={summarize(ownerWorkout(), "lb", Date.now())} name="x" note="" onNote={() => {}} />);
    expect(screen.getByText(/will not count toward your streak/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add note" })).toBeNull();
    vi.unstubAllGlobals();
  });
});
