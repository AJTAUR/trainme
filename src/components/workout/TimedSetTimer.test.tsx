import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as hooks from "@/lib/workout/timedSetHooks";
import * as beepMod from "@/lib/workout/beep";
import { TimedSetTimer } from "./TimedSetTimer";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });

function setup(visibility: "visible" | "hidden") {
  vi.spyOn(hooks, "onTimedSetStarted").mockImplementation(() => {});
  const cancelled = vi.spyOn(hooks, "onTimedSetCancelled").mockImplementation(() => {});
  const beep = vi.spyOn(beepMod, "beep").mockImplementation(() => {});
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(visibility);
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  const onComplete = vi.fn();
  render(<TimedSetTimer setId="s1" setNumber={1} targetSec={10} label="Plank" onComplete={onComplete} />);
  fireEvent.click(screen.getByRole("button", { name: "Start set 1" }));
  return { cancelled, beep, onComplete };
}

describe("TimedSetTimer push cancel", () => {
  it("done at zero while visible: beeps once and cancels the push once", async () => {
    const { cancelled, beep, onComplete } = setup("visible");
    await act(async () => { vi.advanceTimersByTime(11_000); });
    expect(beep).toHaveBeenCalledTimes(1);
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(cancelled).toHaveBeenCalledWith("s1");
    expect(onComplete).toHaveBeenCalledWith(10);
  });

  it("done at zero while hidden: does NOT cancel the push", async () => {
    const { cancelled, beep } = setup("hidden");
    await act(async () => { vi.advanceTimersByTime(11_000); });
    expect(beep).toHaveBeenCalledTimes(1);
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("early finish (Skip) cancels the push", () => {
    const { cancelled, onComplete } = setup("visible");
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalled();
  });

  it("+15s while running only re-schedules (no cancel racing the schedule)", () => {
    const { cancelled } = setup("visible");
    fireEvent.click(screen.getByRole("button", { name: "+15s" }));
    expect(hooks.onTimedSetStarted).toHaveBeenCalledTimes(2);
    expect(cancelled).not.toHaveBeenCalled();
  });
});
