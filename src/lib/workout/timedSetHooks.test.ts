import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onTimedSetCancelled, onTimedSetStarted } from "./timedSetHooks";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("timedSetHooks", () => {
  it("onTimedSetStarted POSTs /api/push/schedule with setId, endsAt and label", () => {
    onTimedSetStarted("s1", 123456, "Plank");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/push/schedule");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ setId: "s1", endsAt: 123456, label: "Plank", seq: expect.any(Number) });
  });

  it("omits the label when none is given", () => {
    onTimedSetStarted("s1", 5);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ setId: "s1", endsAt: 5, seq: expect.any(Number) });
  });

  it("onTimedSetCancelled POSTs /api/push/cancel with the setId", () => {
    onTimedSetCancelled("s1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/push/cancel");
    expect(JSON.parse(init.body)).toEqual({ setId: "s1", seq: expect.any(Number) });
  });

  it("swallows a rejected fetch and a synchronous throw (fire-and-forget)", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(() => onTimedSetStarted("s1", 1)).not.toThrow();
    expect(() => onTimedSetCancelled("s1")).not.toThrow();
    fetchMock.mockImplementation(() => { throw new Error("sync"); });
    expect(() => onTimedSetStarted("s1", 1)).not.toThrow();
    await new Promise((r) => setTimeout(r, 20));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it("seq is strictly increasing across calls even when Date.now() is frozen or goes backwards", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_900_000_000_000);
    onTimedSetStarted("s1", 1); onTimedSetCancelled("s1"); onTimedSetStarted("s1", 2);
    vi.setSystemTime(1_800_000_000_000);
    onTimedSetCancelled("s1");
    vi.useRealTimers();
    const seqs = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body).seq as number);
    expect(seqs).toHaveLength(4);
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBeGreaterThan(seqs[i - 1]);
  });

  it("does nothing while navigator.onLine is false", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    onTimedSetStarted("s1", 1);
    onTimedSetCancelled("s1");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
