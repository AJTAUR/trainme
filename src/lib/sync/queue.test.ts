import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalDbForTests } from "./idb";
import {
  PermanentSyncError, createSyncPoster, deadCount, deadEntries, enqueue, flush, flushWithBackoff,
  pendingBatches, pendingCount, retryDead, startAutoFlush,
} from "./queue";
import { SYNC_LIMITS, type SessionExerciseRow, type SessionRow, type SessionSetRow, type SyncBatch } from "./types";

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

  describe("quarantine of permanently rejected rows", () => {
    const BAD = id(666);
    const rejectBad = vi.fn(async (x: SyncBatch) => {
      if (x.sets.some((r) => r.id === BAD)) throw new PermanentSyncError(400, "unknown sessionExerciseId");
    });
    beforeEach(() => { rejectBad.mockClear(); });

    it("a 400 on an earlier batch does not block a later valid enqueue from syncing", async () => {
      await enqueue(b([set(666)]));
      await flush(rejectBad);
      expect(await pendingCount()).toBe(0);
      expect(await deadCount()).toBe(1);

      await enqueue(b([set(1)]));
      const sent: SyncBatch[] = [];
      await flush(async (x) => { await rejectBad(x); sent.push(x); });
      expect(sent).toEqual([b([set(1)])]);
      expect(await pendingCount()).toBe(0);
      expect(await deadCount()).toBe(1);
      const [dead] = await deadEntries();
      expect(dead.batch.sets.map((r) => r.id)).toEqual([BAD]);
      expect(dead.error).toMatch(/400/);
    });

    it("bisects a mixed batch so valid rows sync and only the bad row is parked", async () => {
      await enqueue(b([set(1), set(2), set(666), set(3), set(4)]));
      const ok: string[] = [];
      await flush(async (x) => { await rejectBad(x); ok.push(...x.sets.map((r) => r.id)); });
      expect(ok.sort()).toEqual([id(1), id(2), id(3), id(4)]);
      expect(await pendingCount()).toBe(0);
      expect((await deadEntries()).flatMap((d) => d.batch.sets.map((r) => r.id))).toEqual([BAD]);
    });

    it("retryDead moves every dead row back to pending (atomically) and notifies the flusher", async () => {
      await enqueue(b([set(666)]));
      await flush(rejectBad);
      await enqueue(b([set(1, { updatedAt: "2026-12-01T07:06:00.000Z" })]));
      expect(await deadCount()).toBe(1);
      expect(await retryDead()).toBe(1);
      expect(await deadCount()).toBe(0);
      expect((await pendingBatches()).flatMap((x) => x.sets.map((r) => r.id)).sort()).toEqual([id(1), BAD]);
      const sent: string[] = [];
      await flush(async (x) => { sent.push(...x.sets.map((r) => r.id)); });
      expect(sent.sort()).toEqual([id(1), BAD]);
      expect(await retryDead()).toBe(0);
    });

    it("a 500 (non-permanent error) keeps the batch queued and quarantines nothing", async () => {
      await enqueue(b([set(1)]));
      await expect(flush(async () => { throw new Error("HTTP 500"); })).rejects.toThrow("500");
      expect(await pendingCount()).toBe(1);
      expect(await deadCount()).toBe(0);
    });
  });

  describe("chunking", () => {
    const SID = "11111111-1111-4111-8111-111111111111";
    const sess: SessionRow = {
      id: SID, status: "active", startedAt: "2026-12-01T07:00:00.000Z", endedAt: null,
      pausedMs: 0, timezone: "UTC", updatedAt: "2026-12-01T07:00:00.000Z",
    };
    const ex: SessionExerciseRow = {
      id: EID, sessionId: SID, position: 0, snapshot: { name: "Squat", muscles: [], media: [] },
      trackingType: "weighted_reps", replacedFrom: null, updatedAt: "2026-12-01T07:00:00.000Z",
    };
    const many = Array.from({ length: 1200 }, (_, i) => set(i + 1));
    const big: SyncBatch = { sessions: [sess], sessionExercises: [ex], sets: many };

    it("splits into posts within SYNC_LIMITS, parents before children", async () => {
      await enqueue(big);
      const sent: SyncBatch[] = [];
      await flush(async (x) => { sent.push(x); });
      expect(sent.length).toBeGreaterThanOrEqual(3);
      for (const x of sent) {
        expect(x.sessions.length).toBeLessThanOrEqual(SYNC_LIMITS.sessions);
        expect(x.sessionExercises.length).toBeLessThanOrEqual(SYNC_LIMITS.sessionExercises);
        expect(x.sets.length).toBeLessThanOrEqual(SYNC_LIMITS.sets);
      }
      const firstSet = sent.findIndex((x) => x.sets.length > 0);
      const lastSession = sent.findLastIndex((x) => x.sessions.length > 0);
      const lastExercise = sent.findLastIndex((x) => x.sessionExercises.length > 0);
      expect(lastSession).toBeLessThanOrEqual(lastExercise);
      expect(lastExercise).toBeLessThan(firstSet);
      expect(sent.flatMap((x) => x.sets).length).toBe(1200);
      expect(await pendingCount()).toBe(0);
    });

    it("a failure midway leaves only the unposted remainder queued", async () => {
      await enqueue(big);
      let n = 0;
      const posted: SyncBatch[] = [];
      const post = async (x: SyncBatch) => {
        if (x.sets.length && ++n === 2) throw new Error("offline");
        posted.push(x);
      };
      await expect(flush(post)).rejects.toThrow("offline");
      const postedSetIds = new Set(posted.flatMap((x) => x.sets.map((r) => r.id)));
      expect(postedSetIds.size).toBe(500);
      const [rest] = await pendingBatches();
      expect(rest.sessions).toEqual([]);
      expect(rest.sessionExercises).toEqual([]);
      expect(rest.sets).toHaveLength(700);
      expect(rest.sets.some((r) => postedSetIds.has(r.id))).toBe(false);
      expect(await pendingCount()).toBe(700);
    });
  });

  describe("createSyncPoster", () => {
    const res = (status: number) => new Response(status === 204 ? null : "x", { status });
    it("resolves on 2xx, throws PermanentSyncError on 400/413/422, plain Error otherwise", async () => {
      const send = (status: number) => createSyncPoster(async () => res(status))(b([set(1)]));
      await expect(send(204)).resolves.toBeUndefined();
      for (const s of [400, 413, 422]) await expect(send(s)).rejects.toBeInstanceOf(PermanentSyncError);
      for (const s of [401, 403, 429, 500, 503]) {
        const err = await send(s).catch((e) => e);
        expect(err).toBeInstanceOf(Error);
        expect(err).not.toBeInstanceOf(PermanentSyncError);
      }
    });

    it("posts JSON to /api/sync", async () => {
      const f = vi.fn(async (_url: string, _init?: RequestInit) => { void _url; void _init; return res(204); });
      await createSyncPoster(f)(b([set(1)]));
      const [url, init] = f.mock.calls[0];
      expect(url).toBe("/api/sync");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual(b([set(1)]));
    });
  });

  describe("startAutoFlush", () => {
    let stop: (() => void) | undefined;
    afterEach(() => { stop?.(); stop = undefined; });
    const fakeTimers = () => {
      const t = { cb: undefined as (() => void) | undefined, cleared: false };
      return {
        t,
        setInterval: (cb: () => void) => { t.cb = cb; return 1; },
        clearInterval: () => { t.cleared = true; },
      };
    };

    it("flushes on the online event and on visibilitychange to visible", async () => {
      const post = vi.fn().mockResolvedValue(undefined);
      const timers = fakeTimers();
      stop = startAutoFlush(post, { flushOnStart: false, flushOnEnqueue: false, ...timers });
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
      expect(timers.t.cleared).toBe(true);
      await enqueue(b([set(3)]));
      window.dispatchEvent(new Event("online"));
      await new Promise((r) => setTimeout(r, 20));
      expect(post).toHaveBeenCalledTimes(2);
    });

    it("flushes after each enqueue", async () => {
      const post = vi.fn().mockResolvedValue(undefined);
      stop = startAutoFlush(post, { flushOnStart: false, ...fakeTimers() });
      await enqueue(b([set(1)]));
      await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
      await vi.waitFor(async () => expect(await pendingCount()).toBe(0));
    });

    it("the periodic tick retries while rows are pending (after backoff gave up)", async () => {
      let fail = true;
      const post = vi.fn(async () => { if (fail) throw new Error("down"); });
      const timers = fakeTimers();
      const sleep = vi.fn().mockResolvedValue(undefined);
      stop = startAutoFlush(post, { flushOnStart: false, maxAttempts: 2, sleep, ...timers });
      await enqueue(b([set(1)]));
      await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
      await new Promise((r) => setTimeout(r, 20));
      expect(await pendingCount()).toBe(1);

      fail = false;
      timers.t.cb!();
      await vi.waitFor(async () => expect(await pendingCount()).toBe(0));
      const calls = post.mock.calls.length;
      timers.t.cb!(); // nothing pending: no post
      await new Promise((r) => setTimeout(r, 20));
      expect(post.mock.calls.length).toBe(calls);
    });
  });
});
