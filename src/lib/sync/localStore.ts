import { emptyBatch } from "./coalesce";
import { ACTIVE_KEY, coalesceInto, getLocalDb, notifyEnqueued } from "./idb";
import type { ActiveWorkout, SessionExerciseRow, SessionRow, SessionSetRow, SyncBatch } from "./types";

export type { ActiveWorkout } from "./types";

/** Test-only fault injection (simulates the tab dying between the two writes). */
export const _testHooks: { afterActiveWrite?: () => void } = {};

function upsertById<T extends { id: string }>(rows: T[], row: T): T[] {
  const i = rows.findIndex((r) => r.id === row.id);
  if (i === -1) return [...rows, row];
  const next = rows.slice();
  next[i] = row;
  return next;
}

/**
 * Read-modify-write the active workout AND enqueue `delta` for sync in ONE
 * IndexedDB transaction over both stores: a row is either in both or neither.
 */
async function mutateAndEnqueue(
  fn: (cur: ActiveWorkout | undefined) => ActiveWorkout | null,
  delta: SyncBatch,
): Promise<void> {
  const db = await getLocalDb();
  const tx = db.transaction(["active", "pending"], "readwrite");
  try {
    const active = tx.objectStore("active");
    const next = fn(await active.get(ACTIVE_KEY));
    if (next) await active.put(next, ACTIVE_KEY);
    else await active.delete(ACTIVE_KEY);
    _testHooks.afterActiveWrite?.();
    await coalesceInto(tx.objectStore("pending"), delta);
  } catch (e) {
    try { tx.abort(); } catch { /* already finished */ }
    await tx.done.catch(() => {});
    throw e;
  }
  await tx.done;
  notifyEnqueued();
}

/**
 * Saves the session as the active workout and queues it for sync. A different
 * session id starts a fresh active workout (the previous one is already queued).
 */
export async function saveSession(s: SessionRow): Promise<void> {
  await mutateAndEnqueue(
    (cur) => (cur && cur.session.id === s.id ? { ...cur, session: s } : { session: s, exercises: [], sets: [] }),
    { ...emptyBatch(), sessions: [s] },
  );
}

export async function saveSessionExercise(e: SessionExerciseRow): Promise<void> {
  await mutateAndEnqueue((cur) => {
    if (!cur) throw new Error("No active session to save an exercise into");
    if (cur.session.id !== e.sessionId) throw new Error("Exercise does not belong to the active session");
    return { ...cur, exercises: upsertById(cur.exercises, e) };
  }, { ...emptyBatch(), sessionExercises: [e] });
}

export async function saveSet(set: SessionSetRow): Promise<void> {
  await mutateAndEnqueue((cur) => {
    if (!cur) throw new Error("No active session to save a set into");
    if (!cur.exercises.some((e) => e.id === set.sessionExerciseId)) {
      throw new Error("Set does not belong to an exercise of the active session");
    }
    return { ...cur, sets: upsertById(cur.sets, set) };
  }, { ...emptyBatch(), sets: [set] });
}

/**
 * Saves the whole in-progress workout and enqueues `delta` (the rows that
 * changed) in ONE transaction. When the workout has ended (completed or
 * abandoned) the active record is removed instead and every row is enqueued,
 * so nothing can be dropped from the sync queue on finish.
 */
export async function saveWorkout(next: ActiveWorkout, delta: SyncBatch): Promise<void> {
  const ended = next.session.status === "completed" || next.session.status === "abandoned";
  await mutateAndEnqueue(
    () => (ended ? null : next),
    ended ? { sessions: [next.session], sessionExercises: next.exercises, sets: next.sets } : delta,
  );
}

export async function loadActiveSession(): Promise<ActiveWorkout | null> {
  const db = await getLocalDb();
  return (await db.get("active", ACTIVE_KEY)) ?? null;
}

/**
 * Clears the active workout. In the same transaction the whole workout is
 * re-enqueued (idempotent: the server ignores equal updatedAt), so finishing
 * can never erase rows that are not in the sync queue.
 */
export async function clearActiveSession(): Promise<void> {
  const db = await getLocalDb();
  const tx = db.transaction(["active", "pending"], "readwrite");
  const active = tx.objectStore("active");
  const cur = await active.get(ACTIVE_KEY);
  if (cur) {
    await coalesceInto(tx.objectStore("pending"), {
      sessions: [cur.session], sessionExercises: cur.exercises, sets: cur.sets,
    });
    await active.delete(ACTIVE_KEY);
  }
  await tx.done;
  if (cur) notifyEnqueued();
}
