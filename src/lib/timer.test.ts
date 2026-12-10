import { describe, it, expect } from "vitest";
import { startTimer, remainingMs, adjust, elapsedMs, formatDuration, formatRemaining } from "./timer";

describe("timer", () => {
  it("startTimer sets endsAt = now + duration", () => {
    expect(startTimer(60, 1_000)).toEqual({ endsAt: 61_000 });
  });

  it("remainingMs is correct after a 5-minute gap with no ticks", () => {
    const t = startTimer(600, 0);
    expect(remainingMs(t, 0)).toBe(600_000);
    expect(remainingMs(t, 5 * 60_000)).toBe(300_000);
  });

  it("remainingMs clamps to 0 after expiry", () => {
    const t = startTimer(60, 0);
    expect(remainingMs(t, 60_000)).toBe(0);
    expect(remainingMs(t, 10 * 60_000)).toBe(0);
  });

  it("adjust +15 and -15", () => {
    const t = startTimer(60, 0);
    expect(adjust(t, 15, 0).endsAt).toBe(75_000);
    expect(adjust(t, -15, 0).endsAt).toBe(45_000);
  });

  it("adjust never moves endsAt before now", () => {
    const t = startTimer(10, 0);
    expect(adjust(t, -15, 5_000).endsAt).toBe(5_000);
    expect(remainingMs(adjust(t, -15, 5_000), 5_000)).toBe(0);
  });
});

describe("elapsedMs", () => {
  it("excludes pausedMs", () => {
    expect(elapsedMs(1_000, 20_000, 101_000)).toBe(80_000);
  });
  it("is never negative", () => {
    expect(elapsedMs(1_000, 50_000, 11_000)).toBe(0);
    expect(elapsedMs(5_000, 0, 1_000)).toBe(0);
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0:00"],
    [59_999, "0:59"],
    [60_000, "1:00"],
    [3_599_999, "59:59"],
    [3_600_000, "1:00:00"],
    [3_661_000, "1:01:01"],
    [-5, "0:00"],
  ])("%i -> %s", (ms, out) => expect(formatDuration(ms)).toBe(out));
});

describe("formatRemaining", () => {
  it.each([
    [0, "0:00"],
    [1, "0:01"],
    [59_999, "1:00"],
    [60_000, "1:00"],
    [60_001, "1:01"],
    [3_599_999, "1:00:00"],
    [3_600_000, "1:00:00"],
    [-1, "0:00"],
  ])("%i -> %s", (ms, out) => expect(formatRemaining(ms)).toBe(out));
});

describe("non-finite input", () => {
  it("treated as 0", () => {
    expect(formatDuration(NaN)).toBe("0:00");
    expect(formatRemaining(NaN)).toBe("0:00");
    expect(formatDuration(Infinity)).toBe("0:00");
    expect(remainingMs({ endsAt: NaN }, 0)).toBe(0);
    expect(elapsedMs(NaN, 0, 5)).toBe(0);
  });
});
