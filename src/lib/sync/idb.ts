import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { ActiveWorkout, SyncBatch } from "./types";

export const ACTIVE_KEY = "active";

export interface TrainMeDB extends DBSchema {
  /** Single record under key "active": the in-progress workout. */
  active: { key: string; value: ActiveWorkout };
  /** Pending sync batches, auto-increment keys (FIFO). */
  pending: { key: number; value: SyncBatch };
}

const DB_NAME = "trainme";
const DB_VERSION = 1;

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
      },
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

/** Test helper: close the cached connection and forget the persist() call. */
export async function resetLocalDbForTests(): Promise<void> {
  const p = dbPromise;
  dbPromise = null;
  persistRequested = false;
  if (p) (await p.catch(() => null))?.close();
}
