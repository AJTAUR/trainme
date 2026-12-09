import { ACTIVE_KEY, getLocalDb } from "./idb";
import type { ActiveWorkout, SessionExerciseRow, SessionRow, SessionSetRow } from "./types";

export type { ActiveWorkout } from "./types";

function upsertById<T extends { id: string }>(rows: T[], row: T): T[] {
  const i = rows.findIndex((r) => r.id === row.id);
  if (i === -1) return [...rows, row];
  const next = rows.slice();
  next[i] = row;
  return next;
}

/** Read-modify-write the active workout inside one IndexedDB transaction. */
async function mutateActive(fn: (cur: ActiveWorkout | undefined) => ActiveWorkout): Promise<void> {
  const db = await getLocalDb();
  const tx = db.transaction("active", "readwrite");
  const cur = await tx.store.get(ACTIVE_KEY);
  let next: ActiveWorkout;
  try {
    next = fn(cur);
  } catch (e) {
    tx.abort();
    await tx.done.catch(() => {});
    throw e;
  }
  await tx.store.put(next, ACTIVE_KEY);
  await tx.done;
}

/** Saves the session as the active workout. A different session id starts a fresh active workout. */
export async function saveSession(s: SessionRow): Promise<void> {
  await mutateActive((cur) =>
    cur && cur.session.id === s.id ? { ...cur, session: s } : { session: s, exercises: [], sets: [] },
  );
}

export async function saveSessionExercise(e: SessionExerciseRow): Promise<void> {
  await mutateActive((cur) => {
    if (!cur) throw new Error("No active session to save an exercise into");
    if (cur.session.id !== e.sessionId) throw new Error("Exercise does not belong to the active session");
    return { ...cur, exercises: upsertById(cur.exercises, e) };
  });
}

export async function saveSet(set: SessionSetRow): Promise<void> {
  await mutateActive((cur) => {
    if (!cur) throw new Error("No active session to save a set into");
    if (!cur.exercises.some((e) => e.id === set.sessionExerciseId)) {
      throw new Error("Set does not belong to an exercise of the active session");
    }
    return { ...cur, sets: upsertById(cur.sets, set) };
  });
}

export async function loadActiveSession(): Promise<ActiveWorkout | null> {
  const db = await getLocalDb();
  return (await db.get("active", ACTIVE_KEY)) ?? null;
}

export async function clearActiveSession(): Promise<void> {
  const db = await getLocalDb();
  await db.delete("active", ACTIVE_KEY);
}
