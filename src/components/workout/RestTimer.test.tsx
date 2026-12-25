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

  it("is an in-flow card: the ScreenFrame bottom bar positions it above the Finish bar", () => {
    render(<RestTimer endsAt={Date.now() + 60_000} onAdjust={() => {}} onSkip={() => {}} />);
    const cls = screen.getByLabelText("Rest timer").className;
    expect(cls).not.toContain("fixed");
    expect(cls).not.toContain("env(safe-area-inset");
  });
});
