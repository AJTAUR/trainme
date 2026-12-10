import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useTimer, useWorkoutClock } from "./useTimer";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});
afterEach(() => vi.useRealTimers());

describe("useTimer", () => {
  it("returns zero/not done for null timer and does not tick", () => {
    const spy = vi.spyOn(globalThis, "setInterval");
    const { result } = renderHook(() => useTimer(null));
    expect(result.current).toEqual({ remainingMs: 0, done: false });
    expect(spy).not.toHaveBeenCalled();
  });

  it("recomputes on interval", () => {
    const { result } = renderHook(() => useTimer({ endsAt: 10_000 }));
    expect(result.current.remainingMs).toBe(10_000);
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(result.current.remainingMs).toBe(8_000);
  });

  it("recomputes on visibilitychange after a time jump with no interval tick", () => {
    const { result } = renderHook(() => useTimer({ endsAt: 600_000 }));
    // jump the clock without running timers (simulates JS suspended while locked)
    vi.setSystemTime(300_000);
    expect(result.current.remainingMs).toBe(600_000);
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(result.current.remainingMs).toBe(300_000);
  });

  it("recomputes on focus", () => {
    const { result } = renderHook(() => useTimer({ endsAt: 600_000 }));
    vi.setSystemTime(100_000);
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(result.current.remainingMs).toBe(500_000);
  });

  it("becomes done and stops ticking", () => {
    const { result } = renderHook(() => useTimer({ endsAt: 1_000 }));
    act(() => { vi.advanceTimersByTime(1_500); });
    act(() => { vi.advanceTimersByTime(10); }); // flush the one-shot resync
    expect(result.current).toEqual({ remainingMs: 0, done: true });
    expect(vi.getTimerCount()).toBe(0);
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(result.current.done).toBe(true);
  });
});

describe("useWorkoutClock", () => {
  it("tracks elapsed excluding paused, via visibility after a jump", () => {
    const { result } = renderHook(() => useWorkoutClock(0, 10_000, false));
    vi.setSystemTime(100_000);
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(result.current).toBe(90_000);
  });

  it("freezes while paused", () => {
    const { result } = renderHook(() => useWorkoutClock(0, 0, true));
    const before = result.current;
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(result.current).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });
});
