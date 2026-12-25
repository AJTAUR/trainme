import { afterEach, describe, expect, it, vi } from "vitest";

const beep = vi.fn();
vi.mock("./beep", () => ({ beep: (...a: unknown[]) => beep(...a), primeAudio: vi.fn() }));
import { buzz, playCue } from "./cues";

afterEach(() => { beep.mockClear(); Reflect.deleteProperty(navigator, "vibrate"); });

describe("cues", () => {
  it("beeps for every cue and vibrates only when asked and available", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    playCue("end", true);
    expect(beep).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledTimes(1);
    playCue("warn", false);
    expect(beep).toHaveBeenCalledTimes(2);
    expect(vibrate).toHaveBeenCalledTimes(1);
  });
  it("works where vibration does not exist (iPhone Safari)", () => {
    expect(() => playCue("go", true)).not.toThrow();
    expect(() => buzz(20, true)).not.toThrow();
  });
  it("a throwing vibrate never breaks the workout", () => {
    Object.defineProperty(navigator, "vibrate", { value: () => { throw new Error("no"); }, configurable: true });
    expect(() => playCue("rest-end", true)).not.toThrow();
  });
});
