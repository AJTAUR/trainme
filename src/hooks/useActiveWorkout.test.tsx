import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { resetLocalDbForTests } from "@/lib/sync/idb";
import { _testHooks, loadActiveSession, saveWorkout } from "@/lib/sync/localStore";
import { pendingBatches } from "@/lib/sync/queue";
import type { SyncBatch } from "@/lib/sync/types";
import { diffWorkout, logSet, startSession } from "@/lib/workout/session";
import { useActiveWorkout } from "./useActiveWorkout";

const template = { id: "t", name: "Legs", items: [{ exerciseId: "squat", trackingType: "weighted_reps" as const, sets: 2, reps: 5, weight: 100, unit: "lb" as const }] };
const H = 3_600_000;

let posted: SyncBatch[];
beforeEach(async () => {
  await resetLocalDbForTests();
  globalThis.indexedDB = new IDBFactory();
  posted = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    posted.push(JSON.parse(init!.body as string));
    return new Response(null, { status: 204 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); _testHooks.afterActiveWrite = undefined; });

describe("useActiveWorkout", () => {
  it("resumes a fresh active workout from IndexedDB", async () => {
    const w = startSession(template, {}, new Date(Date.now() - H), "UTC");
    await saveWorkout(w, diffWorkout(null, w));
    const { result } = renderHook(() => useActiveWorkout());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.workout?.session.id).toBe(w.session.id);
    expect(result.current.staleClosed).toBeNull();
  });

  it("closes a stale (>12 h) workout as abandoned on load and shows no runner", async () => {
    const w = startSession(template, {}, new Date(Date.now() - 13 * H), "UTC");
    await saveWorkout(w, diffWorkout(null, w));
    const { result } = renderHook(() => useActiveWorkout());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.workout).toBeNull();
    expect(result.current.staleClosed?.session.status).toBe("abandoned");
    await waitFor(async () => expect(await loadActiveSession()).toBeNull());
    const sessions = (await pendingBatches()).flatMap((b) => b.sessions);
    expect(sessions.map((s) => s.status)).toEqual(["abandoned"]);
  });

  it("persists every mutation through the atomic save", async () => {
    const { result } = renderHook(() => useActiveWorkout());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    const w = startSession(template, {}, new Date(), "UTC");
    act(() => result.current.begin(w));
    act(() => { result.current.apply((x) => logSet(x, x.exercises[0].id, { actualWeight: 22.5 }, new Date())); });
    await waitFor(async () => expect((await loadActiveSession())?.sets.filter((s) => s.completedAt)).toHaveLength(1));
    expect((await loadActiveSession())?.sets.find((s) => s.completedAt)?.actualWeight).toBe(22.5);
    expect(posted).toEqual([]); // the background flusher uploads; the hook does not post directly
  });

  it("when the local save throws: keeps the workout in memory, flags storageFailed and POSTs the rows directly", async () => {
    const { result } = renderHook(() => useActiveWorkout());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    _testHooks.afterActiveWrite = () => { throw new Error("quota exceeded"); };
    const w = startSession(template, {}, new Date(), "UTC");
    act(() => result.current.begin(w));
    await waitFor(() => expect(result.current.storageFailed).toBe(true));
    expect(result.current.workout?.session.id).toBe(w.session.id);
    await waitFor(() => expect(posted.flatMap((b) => b.sessions).map((s) => s.id)).toContain(w.session.id));
    expect(posted.flatMap((b) => b.sets)).toHaveLength(2);

    act(() => { result.current.apply((x) => logSet(x, x.exercises[0].id, {}, new Date())); });
    await waitFor(() => expect(posted.flatMap((b) => b.sets).some((s) => s.completedAt)).toBe(true));
    expect(result.current.workout?.sets.some((s) => s.completedAt)).toBe(true);
  });
});
