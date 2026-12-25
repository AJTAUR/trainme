import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConfirmDialog from "./ConfirmDialog";

afterEach(cleanup);

function setup() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <div>
      <button type="button">Opener</button>
      <ConfirmDialog title="Delete this workout?" confirmLabel="Delete" danger onConfirm={onConfirm} onCancel={onCancel}>
        <p>Upper will be removed. Past sessions keep their history.</p>
      </ConfirmDialog>
    </div>,
  );
  return { onConfirm, onCancel };
}

describe("ConfirmDialog", () => {
  it("is an accessible modal with the text, Delete and Cancel", () => {
    setup();
    const dialog = screen.getByRole("alertdialog", { name: "Delete this workout?" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveTextContent("Past sessions keep their history.");
    expect(screen.getByRole("button", { name: "Delete" })).toHaveClass("bg-danger");
  });

  it("renders in document.body, outside transformed ancestors like a swiped card", () => {
    const { container } = render(<div style={{ transform: "translateX(0)" }}><ConfirmDialog title="t" confirmLabel="Go" onConfirm={() => {}} onCancel={() => {}} /></div>);
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(document.body.querySelector('[role="alertdialog"]')!.parentElement!.parentElement).toBe(document.body);
  });

  it("focuses Cancel first, never the destructive button", () => {
    setup();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("Escape and Cancel cancel; Delete confirms", () => {
    const { onConfirm, onCancel } = setup();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("traps Tab inside the dialog in both directions", () => {
    setup();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const del = screen.getByRole("button", { name: "Delete" });
    del.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(cancel).toHaveFocus(); // wrapped from the last to the first, never reaching "Opener"
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(del).toHaveFocus();
    screen.getByRole("button", { name: "Opener" }).focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(cancel).toHaveFocus(); // focus that escaped is pulled back in
  });

  it("gives focus back to what opened it", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    const { unmount } = render(<ConfirmDialog title="t" confirmLabel="Go" onConfirm={() => {}} onCancel={() => {}} />);
    expect(opener).not.toHaveFocus();
    unmount();
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("a tap on the backdrop cancels", () => {
    const { onCancel } = setup();
    fireEvent.pointerDown(screen.getByRole("alertdialog").parentElement!);
    expect(onCancel).toHaveBeenCalled();
  });
});
