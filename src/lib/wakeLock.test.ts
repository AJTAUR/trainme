import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { acquireWakeLock } from "./wakeLock";

type Sentinel = EventTarget & { released: boolean; release: () => Promise<void> };
function makeSentinel(): Sentinel {
  const s = new EventTarget() as Sentinel;
  s.released = false;
  s.release = vi.fn(async () => {
    s.released = true;
    s.dispatchEvent(new Event("release"));
  });
  return s;
}
function setVisibility(v: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v });
  document.dispatchEvent(new Event("visibilitychange"));
}
function setWakeLock(request: unknown) {
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: request ? { request } : undefined });
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  setWakeLock(undefined);
  document.querySelectorAll("video").forEach((v) => v.remove());
});

describe("acquireWakeLock", () => {
  it("uses the API when available", async () => {
    const s = makeSentinel();
    const request = vi.fn().mockResolvedValue(s);
    setWakeLock(request);
    const h = await acquireWakeLock();
    expect(request).toHaveBeenCalledWith("screen");
    expect(h).toMatchObject({ held: true, method: "api" });
    h.release();
  });

  it("falls back to video when request rejects", async () => {
    setWakeLock(vi.fn().mockRejectedValue(Object.assign(new Error("x"), { name: "NotAllowedError" })));
    const h = await acquireWakeLock();
    expect(h).toMatchObject({ held: true, method: "video" });
    const v = document.querySelector("video")!;
    expect(v).toBeTruthy();
    expect(v.muted).toBe(true);
    expect(v.getAttribute("muted")).not.toBeNull();
    expect(v.getAttribute("playsinline")).not.toBeNull();
    expect(v.loop).toBe(true);
    h.release();
    expect(document.querySelector("video")).toBeNull();
  });

  it("falls back to video when API is missing", async () => {
    setWakeLock(undefined);
    const h = await acquireWakeLock();
    expect(h.method).toBe("video");
    h.release();
  });

  it("returns none/held false when both unavailable", async () => {
    setWakeLock(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(new Error("blocked"));
    const h = await acquireWakeLock();
    expect(h).toMatchObject({ held: false, method: "none" });
    expect(document.querySelector("video")).toBeNull();
    h.release();
  });

  it("re-requests the lock when visibilitychange fires visible after being hidden", async () => {
    const s1 = makeSentinel();
    const s2 = makeSentinel();
    const request = vi.fn().mockResolvedValueOnce(s1).mockResolvedValueOnce(s2);
    setWakeLock(request);
    const h = await acquireWakeLock();
    const changes: Array<[boolean, string]> = [];
    h.onChange((st) => changes.push([st.held, st.method]));
    setVisibility("hidden");
    await s1.release(); // browser releases on hide
    await flush();
    expect(changes.at(-1)).toEqual([false, "none"]);
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    expect(h.held).toBe(true);
    expect(changes.at(-1)).toEqual([true, "api"]);
    h.release();
  });

  it("release() removes listeners and releases the sentinel", async () => {
    const s = makeSentinel();
    const request = vi.fn().mockResolvedValue(s);
    setWakeLock(request);
    const rm = vi.spyOn(document, "removeEventListener");
    const h = await acquireWakeLock();
    h.release();
    expect(s.release).toHaveBeenCalled();
    expect(rm).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    setVisibility("visible");
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("two rapid visibility toggles leave exactly one outstanding sentinel", async () => {
    const s1 = makeSentinel();
    const sentinels = [s1, makeSentinel(), makeSentinel()];
    let resolveSecond: (s: Sentinel) => void = () => {};
    const request = vi.fn()
      .mockResolvedValueOnce(sentinels[0])
      .mockImplementationOnce(() => new Promise<Sentinel>((r) => { resolveSecond = r; }))
      .mockResolvedValue(sentinels[2]);
    setWakeLock(request);
    const h = await acquireWakeLock();
    setVisibility("hidden");
    await s1.release();
    setVisibility("visible"); // starts re-acquire (pending)
    setVisibility("hidden");
    setVisibility("visible"); // must join/skip, not start another
    expect(request).toHaveBeenCalledTimes(2);
    resolveSecond(sentinels[1]);
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    h.release();
    expect(sentinels[1].release).toHaveBeenCalled();
  });

  it("two rapid acquires create at most one video element", async () => {
    setWakeLock(undefined);
    const h = await acquireWakeLock();
    setVisibility("hidden");
    setVisibility("visible");
    setVisibility("visible");
    await flush();
    expect(document.querySelectorAll("video").length).toBe(1);
    h.release();
    expect(document.querySelectorAll("video").length).toBe(0);
  });
});
