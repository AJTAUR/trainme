import { afterEach, describe, expect, it, vi } from "vitest";

function fakeContext(state: string) {
  const resume = vi.fn(async () => {});
  const node = () => ({ connect: vi.fn((n: unknown) => n), start: vi.fn(), stop: vi.fn(), type: "", frequency: { value: 0 }, gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() } });
  class Ctx { state = state; currentTime = 0; destination = {}; resume = resume; createOscillator = node; createGain = node; }
  return { Ctx, resume };
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("beep audio context", () => {
  it.each(["suspended", "interrupted"])("resumes a context in state %s (iOS reports interrupted after a lock or call)", async (state) => {
    const { Ctx, resume } = fakeContext(state);
    vi.stubGlobal("AudioContext", Ctx);
    const { primeAudio, beep } = await import("./beep");
    primeAudio();
    expect(resume).toHaveBeenCalledTimes(1);
    beep();
    expect(resume).toHaveBeenCalledTimes(2);
  });

  it("does not resume a running context", async () => {
    const { Ctx, resume } = fakeContext("running");
    vi.stubGlobal("AudioContext", Ctx);
    const { primeAudio, beep } = await import("./beep");
    primeAudio();
    beep();
    expect(resume).not.toHaveBeenCalled();
  });
});
