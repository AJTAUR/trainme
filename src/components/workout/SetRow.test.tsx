import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SessionSetRow } from "@/lib/sync/types";
import { SetRow } from "./SetRow";

const planned: SessionSetRow = {
  id: "s1", sessionExerciseId: "e1", setNumber: 2, targetReps: 12, targetWeight: 25, actualReps: null,
  actualWeight: null, unit: "lb", durationSec: null, distance: null, completedAt: null, note: null,
  updatedAt: "2026-12-10T07:00:00.000Z",
};
afterEach(cleanup);

describe("SetRow", () => {
  it("shows targets as editable defaults with numeric keypads", () => {
    render(<SetRow set={planned} trackingType="weighted_reps" onEdit={() => {}} onUndo={() => {}} />);
    const reps = screen.getByLabelText("Set 2 reps");
    const weight = screen.getByLabelText("Set 2 weight (lb)");
    expect(reps).toHaveValue("12");
    expect(weight).toHaveValue("25");
    expect(weight).toHaveAttribute("inputmode", "decimal");
    expect(reps).toHaveAttribute("inputmode", "numeric");
  });

  it("typing a decimal weight commits it exactly on blur", () => {
    const onEdit = vi.fn();
    render(<SetRow set={planned} trackingType="weighted_reps" onEdit={onEdit} onUndo={() => {}} />);
    const weight = screen.getByLabelText("Set 2 weight (lb)");
    fireEvent.change(weight, { target: { value: "22.5" } });
    expect(onEdit).not.toHaveBeenCalled();
    fireEvent.blur(weight);
    expect(onEdit).toHaveBeenCalledWith({ actualWeight: 22.5 });
  });

  it("steppers change reps from the current value; invalid text reverts without saving", () => {
    const onEdit = vi.fn();
    render(<SetRow set={{ ...planned, actualReps: 10 }} trackingType="weighted_reps" onEdit={onEdit} onUndo={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "More reps, set 2" }));
    expect(onEdit).toHaveBeenLastCalledWith({ actualReps: 11 });
    fireEvent.click(screen.getByRole("button", { name: "Fewer reps, set 2" }));
    expect(onEdit).toHaveBeenLastCalledWith({ actualReps: 9 });
    onEdit.mockClear();
    const reps = screen.getByLabelText("Set 2 reps");
    fireEvent.change(reps, { target: { value: "abc" } });
    fireEvent.blur(reps);
    expect(onEdit).not.toHaveBeenCalled();
    expect(reps).toHaveValue("10");
  });

  it("bodyweight rows have no weight input; completed rows are marked done", () => {
    render(<SetRow set={{ ...planned, completedAt: "2026-12-10T07:05:00.000Z", actualReps: 12 }} trackingType="bodyweight_reps" onEdit={() => {}} onUndo={() => {}} />);
    expect(screen.queryByLabelText(/weight/)).toBeNull();
    expect(screen.getByText("Done")).toBeInTheDocument();
  });

  it("completed rows offer Undo (44px target); planned rows do not", () => {
    const onUndo = vi.fn();
    const { rerender } = render(<SetRow set={{ ...planned, completedAt: "2026-12-10T07:05:00.000Z" }} trackingType="weighted_reps" onEdit={() => {}} onUndo={onUndo} />);
    const undo = screen.getByRole("button", { name: "Undo set 2" });
    expect(undo.className).toMatch(/min-h-11/);
    fireEvent.click(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
    rerender(<SetRow set={planned} trackingType="weighted_reps" onEdit={() => {}} onUndo={onUndo} />);
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull();
  });
});
