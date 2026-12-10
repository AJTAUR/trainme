import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalDbForTests } from "./idb";
import {
  _testHooks, clearActiveSession, loadActiveSession, saveSession, saveSessionExercise, saveSet, saveWorkout,
} from "./localStore";
import { flush, pendingBatches, pendingCount } from "./queue";
import type { SessionExerciseRow, SessionRow, SessionSetRow } from "./types";

const SID = "11111111-1111-4111-8111-111111111111";
const EID = "22222222-2222-4222-8222-222222222222";
const SETID = "33333333-3333-4333-8333-333333333333";
const session: SessionRow = {
  id: SID, status: "active", startedAt: "2026-12-01T07:00:00.000Z", endedAt: null,
  pausedMs: 0, timezone: "UTC", updatedAt: "2026-12-01T07:00:00.000Z",
};
const exercise: SessionExerciseRow = {
  id: EID, sessionId: SID, position: 0, snapshot: { name: "Squat", muscles: [], media: [] },
  trackingType: "weighted_reps", replacedFrom: null, updatedAt: "2026-12-01T07:00:00.000Z",
};
const set: SessionSetRow = {
  id: SETID, sessionExerciseId: EID, setNumber: 1, targetReps: 5, targetWeight: 100,
  actualReps: 5, actualWeight: 100, unit: "lb", durationSec: null, distance: null,
  completedAt: "2026-12-01T07:05:00.000Z", note: null, updatedAt: "2026-12-01T07:05:00.000Z",
};

beforeEach(async () => {
  await resetLocalDbForTests();
  globalThis.indexedDB = new IDBFactory();
});

describe("localStore", () => {
  it("returns null when there is no active workout", async () => {
    expect(await loadActiveSession()).toBeNull();
  });

  it("saving a set then reloading returns it (survives a fresh connection)", async () => {
    await saveSession(session);
    await saveSessionExercise(exercise);
    await saveSet(set);
    await resetLocalDbForTests(); // simulate a reload: new connection, same IndexedDB
    expect(await loadActiveSession()).toEqual({ session, exercises: [exercise], sets: [set] });
  });

  it("upserts by id (updating a set replaces it, no duplicate)", async () => {
    await saveSession(session);
    await saveSessionExercise(exercise);
    await saveSet(set);
    await saveSet({ ...set, actualReps: 7, updatedAt: "2026-12-01T07:06:00.000Z" });
    const w = await loadActiveSession();
    expect(w?.sets).toHaveLength(1);
    expect(w?.sets[0].actualReps).toBe(7);
    await saveSession({ ...session, status: "paused" });
    expect((await loadActiveSession())?.session.status).toBe("paused");
    expect((await loadActiveSession())?.sets).toHaveLength(1);
  });

  it("rejects children for a session that is not the active one", async () => {
    await expect(saveSet(set)).rejects.toThrow(/no active/i);
    await saveSession(session);
    await expect(saveSessionExercise({ ...exercise, sessionId: SETID })).rejects.toThrow(/active session/i);
  });

  it("clearActiveSession removes it", async () => {
    await saveSession(session);
    await clearActiveSession();
    expect(await loadActiveSession()).toBeNull();
  });

  it("requests persistent storage once, and tolerates its absence", async () => {
    const persist = vi.fn().mockResolvedValue(true);
    Object.defineProperty(navigator, "storage", { value: { persist }, configurable: true });
    await saveSession(session);
    await loadActiveSession();
    await saveSession(session);
    expect(persist).toHaveBeenCalledTimes(1);
    Object.defineProperty(navigator, "storage", { value: undefined, configurable: true });
    await resetLocalDbForTests();
    await expect(loadActiveSession()).resolves.not.toBeUndefined();
  });

  describe("atomic save + enqueue", () => {
    it("every save also lands in the pending queue", async () => {
      await saveSession(session);
      await saveSessionExercise(exercise);
      await saveSet(set);
      expect(await pendingBatches()).toEqual([{ sessions: [session], sessionExercises: [exercise], sets: [set] }]);
    });

    it("a failure between the active write and the enqueue leaves neither store changed", async () => {
      await saveSession(session);
      await saveSessionExercise(exercise);
      _testHooks.afterActiveWrite = () => { throw new Error("tab killed"); };
      try {
        await expect(saveSet(set)).rejects.toThrow("tab killed");
      } finally {
        _testHooks.afterActiveWrite = undefined;
      }
      expect((await loadActiveSession())?.sets).toEqual([]);
      expect((await pendingBatches()).flatMap((x) => x.sets)).toEqual([]);
    });

    it("saveWorkout stores the whole workout (incl. local-only fields) and enqueues the delta in one transaction", async () => {
      const w = { session, exercises: [exercise], sets: [set], templateName: "Legs", pausedAt: null };
      await saveWorkout(w, { sessions: [session], sessionExercises: [exercise], sets: [] });
      expect(await loadActiveSession()).toEqual(w);
      expect(await pendingBatches()).toEqual([{ sessions: [session], sessionExercises: [exercise], sets: [] }]);

      _testHooks.afterActiveWrite = () => { throw new Error("tab killed"); };
      const edited = { ...set, actualReps: 9, updatedAt: "2026-12-01T07:09:00.000Z" };
      try {
        await expect(saveWorkout({ ...w, sets: [edited] }, { sessions: [], sessionExercises: [], sets: [edited] })).rejects.toThrow("tab killed");
      } finally {
        _testHooks.afterActiveWrite = undefined;
      }
      expect(await loadActiveSession()).toEqual(w);
      expect((await pendingBatches()).flatMap((x) => x.sets)).toEqual([]);
    });

    it("saveWorkout of an ended workout clears the active record and enqueues every row", async () => {
      const w = { session, exercises: [exercise], sets: [set] };
      await saveWorkout(w, { sessions: [session], sessionExercises: [exercise], sets: [set] });
      await flush(async () => {});
      const done = { ...w, session: { ...session, status: "completed" as const, endedAt: "2026-12-01T08:00:00.000Z", updatedAt: "2026-12-01T08:00:00.000Z" } };
      await saveWorkout(done, { sessions: [done.session], sessionExercises: [], sets: [] });
      expect(await loadActiveSession()).toBeNull();
      expect(await pendingBatches()).toEqual([{ sessions: [done.session], sessionExercises: [exercise], sets: [set] }]);
    });

    it("clearActiveSession after save leaves the data in pending, even if already flushed", async () => {
      await saveSession(session);
      await saveSessionExercise(exercise);
      await saveSet(set);
      await flush(async () => {});
      expect(await pendingCount()).toBe(0);
      await clearActiveSession();
      expect(await loadActiveSession()).toBeNull();
      expect(await pendingBatches()).toEqual([{ sessions: [session], sessionExercises: [exercise], sets: [set] }]);
    });
  });
});
