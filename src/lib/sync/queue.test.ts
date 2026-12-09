import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalDbForTests } from "./idb";
import { enqueue, flush, flushWithBackoff, pendingBatches, startAutoFlush } from "./queue";
import type { SessionSetRow, SyncBatch } from "./types";

const EID = "22222222-2222-4222-8222-222222222222";
const id = (n: number) => `33333333-3333-4333-8333-${String(n).padStart(12, "0")}`;
const set = (n: number, o: Partial<SessionSetRow> = {}): SessionSetRow => ({
  id: id(n), sessionExerciseId: EID, setNumber: n, targetReps: 5, targetWeight: 100,
  actualReps: 5, actualWeight: 100, unit: "lb", durationSec: null, distance: null,
  completedAt: "2026-12-01T07:05:00.000Z", note: null, updatedAt: "2026-12-01T07:05:00.000Z", ...o,
});
const b = (sets: SessionSetRow[]): SyncBatch => ({ sessions: [], sessionExercises: [], sets });

beforeEach(async () => {
  await resetLocalDbForTests();
  globalThis.indexedDB = new IDBFactory();
});

describe("queue", () => {
  it("flush with a failing post keeps the batch; a retry succeeds without duplicates", async () => {
    await enqueue(b([set(1)]));
    const failing = vi.fn().mockRejectedValue(new Error("offline"));
    await expect(flush(failing)).rejects.toThrow("offline");
    expect(failing).toHaveBeenCalledTimes(1);
    expect(await pendingBatches()).toEqual([b([set(1)])]);

    const sent: SyncBatch[] = [];
    await flush(async (x) => { sent.push(x); });
    expect(sent).toEqual([b([set(1)])]);
    expect(await pendingBatches()).toEqual([]);

    await flush(async (x) => { sent.push(x); });
    expect(sent).toHaveLength(1);
  });

  it("coalesces: enqueuing newer snapshots of the same ids keeps one entry per id (latest updatedAt)", async () => {
    await enqueue(b([set(1, { actualReps: 1, updatedAt: "2026-12-01T07:01:00.000Z" })]));
    await enqueue(b([set(1, { actualReps: 3, updatedAt: "2026-12-01T07:03:00.000Z" }), set(2)]));
    await enqueue(b([set(1, { actualReps: 2, updatedAt: "2026-12-01T07:02:00.000Z" })]));
    const pending = await pendingBatches();
    expect(pending).toHaveLength(1);
    expect(pending[0].sets).toHaveLength(2);
    expect(pending[0].sets.find((s) => s.id === id(1))?.actualReps).toBe(3);
  });

  it("rows enqueued while a post is in flight are not lost when it succeeds", async () => {
    await enqueue(b([set(1)]));
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const sent: SyncBatch[] = [];
    const p = flush(async (x) => { sent.push(x); await gate; });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await enqueue(b([set(2), set(1, { actualReps: 9, updatedAt: "2026-12-01T08:00:00.000Z" })]));
    release();
    await p;
    const pending = await pendingBatches();
    expect(pending).toHaveLength(1);
    expect(pending[0].sets.map((s) => s.id).sort()).toEqual([id(1), id(2)]);
    expect(pending[0].sets.find((s) => s.id === id(1))?.actualReps).toBe(9);
  });

  it("flushWithBackoff retries with exponential delays via the injected sleep", async () => {
    await enqueue(b([set(1)]));
    const sleep = vi.fn().mockResolvedValue(undefined);
    let calls = 0;
    const post = vi.fn(async () => { calls++; if (calls < 3) throw new Error("fail"); });
    await flushWithBackoff(post, { sleep, baseMs: 100, maxAttempts: 5 });
    expect(post).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([100, 200]);
    expect(await pendingBatches()).toEqual([]);
  });

  it("flushWithBackoff gives up after maxAttempts and rethrows, keeping the batch", async () => {
    await enqueue(b([set(1)]));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const post = vi.fn().mockRejectedValue(new Error("down"));
    await expect(flushWithBackoff(post, { sleep, baseMs: 100, maxMs: 150, maxAttempts: 3 })).rejects.toThrow("down");
    expect(post).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([100, 150]);
    expect(await pendingBatches()).toHaveLength(1);
  });

  describe("startAutoFlush", () => {
    let stop: (() => void) | undefined;
    afterEach(() => { stop?.(); stop = undefined; });

    it("flushes on the online event and on visibilitychange to visible", async () => {
      const post = vi.fn().mockResolvedValue(undefined);
      stop = startAutoFlush(post, { flushOnStart: false });
      await enqueue(b([set(1)]));
      window.dispatchEvent(new Event("online"));
      await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));

      await enqueue(b([set(2)]));
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
      await vi.waitFor(async () => expect(await pendingBatches()).toEqual([]));

      stop();
      stop = undefined;
      await enqueue(b([set(3)]));
      window.dispatchEvent(new Event("online"));
      await new Promise((r) => setTimeout(r, 20));
      expect(post).toHaveBeenCalledTimes(2);
    });
  });
});
