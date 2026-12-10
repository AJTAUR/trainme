import { openDB, type DBSchema, type IDBPDatabase, type IDBPObjectStore, type StoreNames } from "idb";
import { isEmpty, mergeBatch } from "./coalesce";
import type { ActiveWorkout, SyncBatch } from "./types";

export const ACTIVE_KEY = "active";

/** A row the server permanently rejected, kept for diagnostics/export. */
export type DeadEntry = { batch: SyncBatch; error: string; failedAt: string };

export interface TrainMeDB extends DBSchema {
  /** Single record under key "active": the in-progress workout. */
  active: { key: string; value: ActiveWorkout };
  /** Pending sync batches, auto-increment keys (FIFO). */
  pending: { key: number; value: SyncBatch };
  /** Quarantine: rows the server rejected as invalid (never retried automatically). */
  dead: { key: number; value: DeadEntry };
}

const DB_NAME = "trainme";
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<TrainMeDB>> | null = null;
let persistRequested = false;

/** Ask the browser not to evict our storage. Once per page load; absence is fine. */
function requestPersistence(): void {
  if (persistRequested) return;
  persistRequested = true;
  try {
    const p = typeof navigator !== "undefined" ? navigator.storage?.persist?.() : undefined;
    void p?.catch?.(() => {});
  } catch {
    // best effort
  }
}

export function getLocalDb(): Promise<IDBPDatabase<TrainMeDB>> {
  requestPersistence();
  if (!dbPromise) {
    dbPromise = openDB<TrainMeDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("active")) db.createObjectStore("active");
        if (!db.objectStoreNames.contains("pending")) db.createObjectStore("pending", { autoIncrement: true });
        if (!db.objectStoreNames.contains("dead")) db.createObjectStore("dead", { autoIncrement: true });
      },
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

type PendingStore = IDBPObjectStore<TrainMeDB, ArrayLike<StoreNames<TrainMeDB>>, "pending", "readwrite">;

/**
 * Coalesce `batch` into the newest pending entry (latest updatedAt per id) inside
 * the caller's transaction, so callers can combine it atomically with other writes.
 */
export async function coalesceInto(store: PendingStore, batch: SyncBatch): Promise<void> {
  if (isEmpty(batch)) return;
  const last = await store.openCursor(null, "prev");
  if (last) await last.update(mergeBatch(last.value, batch));
  else await store.add(mergeBatch({ sessions: [], sessionExercises: [], sets: [] }, batch));
}

const enqueueListeners = new Set<() => void>();

/** Subscribe to "something was enqueued" (fires after the transaction commits). */
export function onEnqueued(fn: () => void): () => void {
  enqueueListeners.add(fn);
  return () => { enqueueListeners.delete(fn); };
}

export function notifyEnqueued(): void {
  for (const fn of enqueueListeners) {
    try { fn(); } catch { /* listener errors must not break saves */ }
  }
}

/** Test helper: close the cached connection and forget the persist() call. */
export async function resetLocalDbForTests(): Promise<void> {
  const p = dbPromise;
  dbPromise = null;
  persistRequested = false;
  if (p) (await p.catch(() => null))?.close();
}
