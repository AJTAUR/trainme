import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FinishBar } from "./FinishBar";

afterEach(cleanup);
const base = { startedAt: Date.now() - 65_000, pausedMs: 0, pausedAt: null, paused: false, onPause: () => {}, onResume: () => {}, onDiscard: () => {} };

describe("FinishBar", () => {
  it("shows the workout clock and Pause/Resume", () => {
    const onPause = vi.fn();
    const { rerender } = render(<FinishBar {...base} loggedSets={0} onFinish={() => {}} onPause={onPause} />);
    expect(screen.getByLabelText("Workout time")).toHaveTextContent(/^1:0[5-6]$/);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(onPause).toHaveBeenCalled();
    rerender(<FinishBar {...base} paused pausedAt={Date.now()} loggedSets={0} onFinish={() => {}} />);
    expect(screen.getByRole("button", { name: "Resume" })).toBeInTheDocument();
  });

  it("with zero logged sets the confirm dialog says it will be saved as abandoned and not count", () => {
    const onFinish = vi.fn();
    render(<FinishBar {...base} loggedSets={0} onFinish={onFinish} />);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(/saved as abandoned/i);
    expect(dialog).toHaveTextContent(/does not count toward your streak/i);
    fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onFinish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    fireEvent.click(screen.getByRole("button", { name: "Save as abandoned" }));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("with logged sets the dialog confirms finishing and offers discard", () => {
    const onFinish = vi.fn();
    const onDiscard = vi.fn();
    render(<FinishBar {...base} loggedSets={3} onFinish={onFinish} onDiscard={onDiscard} />);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("3 sets logged");
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/does not count toward your streak/i);
    fireEvent.click(screen.getByRole("button", { name: "Finish workout" }));
    expect(onFinish).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    fireEvent.click(screen.getByRole("button", { name: /Discard/ }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
