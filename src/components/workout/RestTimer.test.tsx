import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

const beep = vi.fn();
vi.mock("@/lib/workout/beep", () => ({ beep: () => beep(), primeAudio: vi.fn() }));

import { RestTimer } from "./RestTimer";

afterEach(() => { cleanup(); vi.useRealTimers(); beep.mockClear(); });

describe("RestTimer", () => {
  it("beeps once when the rest is over", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    render(<RestTimer endsAt={Date.now() + 2000} onAdjust={() => {}} onSkip={() => {}} />);
    expect(beep).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(2500); });
    expect(screen.getByText("Go!")).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(2000); });
    expect(beep).toHaveBeenCalledTimes(1);
  });

  it("sits above the Finish bar (3rem up, 4.5rem + 1px tall: its top is at 7.5rem + 1px)", () => {
    render(<RestTimer endsAt={Date.now() + 60_000} onAdjust={() => {}} onSkip={() => {}} />);
    expect(screen.getByLabelText("Rest timer").className).toContain("bottom-[calc(8.25rem+env(safe-area-inset-bottom))]");
  });
});
