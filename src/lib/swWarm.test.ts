import { afterEach, describe, expect, it, vi } from "vitest";
import { clearOfflineShell, warmOfflineData, warmOfflineShell } from "./swWarm";

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("warmOfflineShell", () => {
  it("asks the active worker to warm when online", async () => {
    const postMessage = vi.fn();
    vi.stubGlobal("navigator", { onLine: true, serviceWorker: { ready: Promise.resolve({ active: { postMessage } }) } });
    warmOfflineShell();
    await flush();
    expect(postMessage).toHaveBeenCalledWith({ type: "warm" });
  });
  it("does nothing offline, without a worker, or when ready rejects", async () => {
    const postMessage = vi.fn();
    vi.stubGlobal("navigator", { onLine: false, serviceWorker: { ready: Promise.resolve({ active: { postMessage } }) } });
    warmOfflineShell();
    vi.stubGlobal("navigator", { onLine: true });
    expect(() => warmOfflineShell()).not.toThrow();
    vi.stubGlobal("navigator", { onLine: true, serviceWorker: { ready: Promise.reject(new Error("x")) } });
    expect(() => warmOfflineShell()).not.toThrow();
    vi.stubGlobal("navigator", { onLine: true, serviceWorker: { ready: Promise.resolve({ active: null }) } });
    expect(() => warmOfflineShell()).not.toThrow();
    await flush();
    expect(postMessage).not.toHaveBeenCalled();
  });
});

describe("clearOfflineShell", () => {
  it("removes the offline copies from localStorage and tells the controlling worker to clear", () => {
    localStorage.setItem("trainme.templates", "[]");
    localStorage.setItem("trainme.exerciseLookup", "{}");
    localStorage.setItem("other", "keep");
    const postMessage = vi.fn();
    vi.stubGlobal("navigator", { serviceWorker: { controller: { postMessage } } });
    clearOfflineShell();
    expect(localStorage.getItem("trainme.templates")).toBeNull();
    expect(localStorage.getItem("trainme.exerciseLookup")).toBeNull();
    expect(localStorage.getItem("other")).toBe("keep");
    expect(postMessage).toHaveBeenCalledWith({ type: "clear" });
  });
  it("falls back to the ready worker when the page is not controlled", async () => {
    const postMessage = vi.fn();
    vi.stubGlobal("navigator", { serviceWorker: { controller: null, ready: Promise.resolve({ active: { postMessage } }) } });
    clearOfflineShell();
    await flush();
    expect(postMessage).toHaveBeenCalledWith({ type: "clear" });
  });
  it("never throws (no worker, storage or postMessage failing)", () => {
    vi.stubGlobal("navigator", {});
    expect(() => clearOfflineShell()).not.toThrow();
    vi.stubGlobal("navigator", { serviceWorker: { controller: { postMessage: () => { throw new Error("x"); } } } });
    vi.stubGlobal("localStorage", { removeItem: () => { throw new Error("denied"); } });
    expect(() => clearOfflineShell()).not.toThrow();
  });
});

describe("warmOfflineData", () => {
  it("saves the workouts list and their exercise names so Start works offline later", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/templates") return Response.json([{ id: "t1", name: "Day A", items: [{ exerciseId: "e1" }, { exerciseId: "e2" }, { exerciseId: "e1" }] }]);
      if (url.startsWith("/api/exercises?ids=")) return Response.json([{ id: "e1", name: "Bench", primaryMuscles: [], imageUrls: [], mediaUrl: null }]);
      return new Response("", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await warmOfflineData();
    expect(JSON.parse(localStorage.getItem("trainme.templates")!)[0].id).toBe("t1");
    expect(fetchMock).toHaveBeenCalledWith("/api/exercises?ids=e1,e2");
    expect(JSON.parse(localStorage.getItem("trainme.exerciseLookup")!).e1.name).toBe("Bench");
  });
  it("keeps the old copy and never throws when signed out, offline or failing", async () => {
    localStorage.setItem("trainme.templates", '[{"id":"old"}]');
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Unauthorized" }, { status: 401 })));
    await expect(warmOfflineData()).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(warmOfflineData()).resolves.toBeUndefined();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("navigator", { onLine: false });
    await warmOfflineData();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(localStorage.getItem("trainme.templates")).toBe('[{"id":"old"}]');
  });
});

describe("warmOfflineData and log out", () => {
  it("a log out while the list is downloading wins: nothing is written afterwards", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/templates") { await held; return Response.json([{ id: "t1", name: "A", items: [{ exerciseId: "e1" }] }]); }
      return Response.json([{ id: "e1", name: "Bench", primaryMuscles: [], imageUrls: [], mediaUrl: null }]);
    }));
    const warming = warmOfflineData();
    clearOfflineShell();
    release();
    await warming;
    expect(localStorage.getItem("trainme.templates")).toBeNull();
    expect(localStorage.getItem("trainme.exerciseLookup")).toBeNull();
  });
  it("a log out while exercise names download removes the list already written", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === "/api/templates") return Response.json([{ id: "t1", name: "A", items: [{ exerciseId: "e1" }] }]);
      await held;
      return Response.json([{ id: "e1", name: "Bench", primaryMuscles: [], imageUrls: [], mediaUrl: null }]);
    }));
    const warming = warmOfflineData();
    await new Promise((r) => setTimeout(r, 5));
    expect(localStorage.getItem("trainme.templates")).not.toBeNull();
    clearOfflineShell();
    release();
    await warming;
    expect(localStorage.getItem("trainme.templates")).toBeNull();
    expect(localStorage.getItem("trainme.exerciseLookup")).toBeNull();
  });
});
