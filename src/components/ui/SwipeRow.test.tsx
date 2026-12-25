import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SwipeRow from "./SwipeRow";

const longPress = vi.fn();
const action = vi.fn();
const clicked = vi.fn();

function Harness({ startOpen = false }: { startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div>
      <SwipeRow label="Upper" open={open} onOpenChange={setOpen} onLongPress={longPress} onAction={action}>
        <a href="#x" onClick={(e) => { e.preventDefault(); clicked(); }}>Upper body</a>
      </SwipeRow>
      <button type="button">Elsewhere</button>
    </div>
  );
}

const surface = () => document.querySelector<HTMLElement>("[data-row-surface]")!;
const down = (x: number, y: number) => fireEvent.pointerDown(surface(), { clientX: x, clientY: y, pointerId: 1, pointerType: "touch", button: 0 });
const move = (x: number, y: number) => fireEvent.pointerMove(surface(), { clientX: x, clientY: y, pointerId: 1, pointerType: "touch" });
const up = () => fireEvent.pointerUp(surface(), { pointerId: 1, pointerType: "touch" });
const tx = () => /translateX\((-?[\d.]+)px\)/.exec(surface().style.transform)?.[1];

beforeEach(() => {
  vi.useFakeTimers();
  longPress.mockReset(); action.mockReset(); clicked.mockReset();
  Object.defineProperty(navigator, "vibrate", { value: vi.fn(), configurable: true });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("SwipeRow long press", () => {
  it("fires after 500 ms with a light vibration and scales the card down", () => {
    render(<Harness />);
    down(100, 100);
    expect(surface().style.transform).toContain("scale(0.98)");
    act(() => { vi.advanceTimersByTime(499); });
    expect(longPress).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(2); });
    expect(longPress).toHaveBeenCalledTimes(1);
    expect(navigator.vibrate).toHaveBeenCalledWith(10);
    up();
    expect(surface().style.transform).toContain("scale(1)");
  });

  it("does not fire when the finger moves more than 8px (scrolling)", () => {
    render(<Harness />);
    down(100, 100);
    move(100, 112);
    act(() => { vi.advanceTimersByTime(800); });
    expect(longPress).not.toHaveBeenCalled();
    expect(tx()).toBe("0");
  });

  it("does not fire when released early, and the tap reaches the link", () => {
    render(<Harness />);
    down(100, 100);
    act(() => { vi.advanceTimersByTime(200); });
    up();
    fireEvent.click(screen.getByRole("link"));
    act(() => { vi.advanceTimersByTime(800); });
    expect(longPress).not.toHaveBeenCalled();
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("the click after a long press does not follow the link", () => {
    render(<Harness />);
    down(100, 100);
    act(() => { vi.advanceTimersByTime(600); });
    up();
    fireEvent.click(screen.getByRole("link"));
    expect(clicked).not.toHaveBeenCalled();
  });

  it("a cancelled pointer (the browser took the touch to scroll) cancels it", () => {
    render(<Harness />);
    down(100, 100);
    fireEvent.pointerCancel(surface(), { pointerId: 1 });
    act(() => { vi.advanceTimersByTime(800); });
    expect(longPress).not.toHaveBeenCalled();
  });
});

describe("SwipeRow swipe left", () => {
  it("follows the finger, snaps open at 80px and reveals Delete", () => {
    render(<Harness />);
    expect(screen.getByLabelText("Delete Upper")).toHaveAttribute("aria-hidden", "true");
    down(300, 100);
    move(250, 102);
    expect(tx()).toBe("-50");
    move(220, 102);
    up();
    expect(tx()).toBe("-80");
    expect(screen.getByRole("button", { name: "Delete Upper" })).toHaveAttribute("aria-hidden", "false");
    expect(longPress).not.toHaveBeenCalled();
  });

  it("snaps back when released early", () => {
    render(<Harness />);
    down(300, 100); move(275, 100); up();
    expect(tx()).toBe("0");
  });

  it("a vertical drag never opens it", () => {
    render(<Harness />);
    down(300, 100); move(296, 150); move(200, 180); up();
    expect(tx()).toBe("0");
  });

  it("the click that ends a swipe does not follow the link", () => {
    render(<Harness />);
    down(300, 100); move(200, 100); up();
    fireEvent.click(screen.getByRole("link"));
    expect(clicked).not.toHaveBeenCalled();
  });

  it("Delete calls onAction and closes", () => {
    render(<Harness startOpen />);
    expect(tx()).toBe("-80");
    fireEvent.click(screen.getByRole("button", { name: "Delete Upper" }));
    expect(action).toHaveBeenCalledTimes(1);
    expect(tx()).toBe("0");
  });

  it("swiping back closes; tapping the card closes instead of opening it; tapping elsewhere closes", () => {
    const { unmount } = render(<Harness startOpen />);
    down(100, 100); move(180, 100); up();
    expect(tx()).toBe("0");
    unmount();

    render(<Harness startOpen />);
    down(100, 100); up();
    expect(tx()).toBe("0");
    fireEvent.click(screen.getByRole("link"));
    expect(clicked).not.toHaveBeenCalled();
    cleanup();

    render(<Harness startOpen />);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Elsewhere" }));
    expect(tx()).toBe("0");
  });
});
