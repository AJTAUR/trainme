import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useTimer, useWorkoutClock, useWakeLock } from "./useTimer";
import * as wl from "@/lib/wakeLock";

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

describe("fresh clock on input change", () => {
  it("a NEW timer after done renders the correct remaining on the very first render", () => {
    const { result, rerender } = renderHook(({ t }) => useTimer(t), { initialProps: { t: { endsAt: 60_000 } as { endsAt: number } | null } });
    act(() => { vi.advanceTimersByTime(61_000); });
    expect(result.current.done).toBe(true);
    vi.setSystemTime(300_000); // time passes with no ticking
    const seen: number[] = [];
    rerender({ t: { endsAt: 360_000 } });
    seen.push(result.current.remainingMs);
    expect(seen[0]).toBe(60_000);
    expect(result.current.done).toBe(false);
  });

  it("useWorkoutClock never drops on resume", () => {
    const { result, rerender } = renderHook(({ p, paused }) => useWorkoutClock(0, p, paused), { initialProps: { p: 0, paused: false } });
    act(() => { vi.advanceTimersByTime(100_000); });
    rerender({ p: 0, paused: true });
    const before = result.current;
    expect(before).toBe(100_000);
    vi.setSystemTime(160_000); // 60s paused, no ticking
    rerender({ p: 60_000, paused: false });
    expect(result.current).toBeGreaterThanOrEqual(before);
    expect(result.current).toBe(100_000);
  });
});

describe("useWakeLock", () => {
  type H = Awaited<ReturnType<typeof wl.acquireWakeLock>>;
  function fakeHandle(init: { held: boolean; method: "api" | "video" | "none" }) {
    let cb: ((s: wl.WakeLockState) => void) | null = null;
    const h = { ...init, acquiring: false, release: vi.fn(), onChange: vi.fn((c) => { cb = c; return () => { cb = null; }; }) };
    return { h: h as unknown as H, emit: (s: wl.WakeLockState) => cb?.(s), raw: h };
  }
  const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

  it("no warning when held; releases on unmount", async () => {
    const f = fakeHandle({ held: true, method: "api" });
    vi.spyOn(wl, "acquireWakeLock").mockResolvedValue(f.h);
    const { result, unmount } = renderHook(() => useWakeLock(true));
    await flush();
    expect(result.current).toEqual({ held: true, method: "api", warning: null });
    unmount();
    expect(f.raw.release).toHaveBeenCalled();
  });

  it("warns only when both methods failed", async () => {
    const f = fakeHandle({ held: false, method: "none" });
    vi.spyOn(wl, "acquireWakeLock").mockResolvedValue(f.h);
    const { result } = renderHook(() => useWakeLock(true));
    expect(result.current.warning).toBeNull(); // before any attempt completes
    await flush();
    expect(result.current.warning).toBe("Screen may lock during your workout");
  });

  it("no warning while re-acquiring", async () => {
    const f = fakeHandle({ held: true, method: "api" });
    vi.spyOn(wl, "acquireWakeLock").mockResolvedValue(f.h);
    const { result } = renderHook(() => useWakeLock(true));
    await flush();
    act(() => f.emit({ held: false, method: "none", acquiring: true }));
    expect(result.current.warning).toBeNull();
    act(() => f.emit({ held: true, method: "api", acquiring: false }));
    expect(result.current.held).toBe(true);
  });

  it("toggling active off releases; inactive does not acquire", async () => {
    const f = fakeHandle({ held: true, method: "api" });
    const spy = vi.spyOn(wl, "acquireWakeLock").mockResolvedValue(f.h);
    const { result, rerender } = renderHook(({ a }) => useWakeLock(a), { initialProps: { a: false } });
    expect(spy).not.toHaveBeenCalled();
    rerender({ a: true });
    await flush();
    expect(result.current.held).toBe(true);
    rerender({ a: false });
    expect(f.raw.release).toHaveBeenCalled();
    expect(result.current).toEqual({ held: false, method: "none", warning: null });
  });
});
