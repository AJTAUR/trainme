import { getLocalDb } from "./idb";
import type { SyncBatch } from "./types";

type Row = { id: string; updatedAt: string };
const KINDS = ["sessions", "sessionExercises", "sets"] as const;

const newer = (a: Row, b: Row) => Date.parse(a.updatedAt) > Date.parse(b.updatedAt);

/** Merge rows into `base`, keeping the latest `updatedAt` per id (ties keep `base`). */
function mergeRows<T extends Row>(base: T[], incoming: T[]): T[] {
  const m = new Map(base.map((r) => [r.id, r]));
  for (const r of incoming) {
    const prev = m.get(r.id);
    if (!prev || newer(r, prev)) m.set(r.id, r);
  }
  return [...m.values()];
}

function mergeBatch(a: SyncBatch, b: SyncBatch): SyncBatch {
  return {
    sessions: mergeRows(a.sessions, b.sessions),
    sessionExercises: mergeRows(a.sessionExercises, b.sessionExercises),
    sets: mergeRows(a.sets, b.sets),
  };
}

/** Remove from `stored` exactly the row versions that were posted (same id AND updatedAt). */
function subtractPosted(stored: SyncBatch, posted: SyncBatch): SyncBatch {
  const out = {} as SyncBatch;
  for (const k of KINDS) {
    const sent = new Map((posted[k] as Row[]).map((r) => [r.id, r.updatedAt]));
    (out as Record<string, Row[]>)[k] = (stored[k] as Row[]).filter((r) => sent.get(r.id) !== r.updatedAt);
  }
  return out;
}

const isEmpty = (b: SyncBatch) => KINDS.every((k) => b[k].length === 0);

/**
 * Queue a batch for upload. Coalesces into the newest pending entry (latest
 * updatedAt per id), so a long offline session does not grow the queue.
 */
export async function enqueue(batch: SyncBatch): Promise<void> {
  if (isEmpty(batch)) return;
  const db = await getLocalDb();
  const tx = db.transaction("pending", "readwrite");
  const last = await tx.store.openCursor(null, "prev");
  if (last) await last.update(mergeBatch(last.value, batch));
  else await tx.store.add(mergeBatch({ sessions: [], sessionExercises: [], sets: [] }, batch));
  await tx.done;
}

/** Pending batches in FIFO order (for diagnostics/tests). */
export async function pendingBatches(): Promise<SyncBatch[]> {
  const db = await getLocalDb();
  return db.getAll("pending");
}

/**
 * Post queued batches in order. A batch is removed only after `post` resolves;
 * rows re-enqueued while it was in flight (different updatedAt or new ids) stay
 * queued. On failure the batch stays queued and the error is rethrown. No timers.
 */
export async function flush(post: (b: SyncBatch) => Promise<void>): Promise<void> {
  const db = await getLocalDb();
  const keys = await db.getAllKeys("pending");
  for (const key of keys) {
    const batch = await db.get("pending", key);
    if (!batch) continue;
    if (!isEmpty(batch)) await post(batch); // throws -> batch stays queued
    const tx = db.transaction("pending", "readwrite");
    const current = await tx.store.get(key);
    if (current) {
      const rest = subtractPosted(current, batch);
      if (isEmpty(rest)) await tx.store.delete(key);
      else await tx.store.put(rest, key);
    }
    await tx.done;
  }
}

export type BackoffOptions = {
  maxAttempts?: number;
  baseMs?: number;
  maxMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `flush` with exponential backoff: waits baseMs, 2*baseMs, ... (capped at maxMs) between attempts. */
export async function flushWithBackoff(
  post: (b: SyncBatch) => Promise<void>,
  { maxAttempts = 5, baseMs = 1_000, maxMs = 30_000, sleep = defaultSleep }: BackoffOptions = {},
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await flush(post);
      return;
    } catch (e) {
      if (attempt >= maxAttempts) throw e;
      await sleep(Math.min(baseMs * 2 ** (attempt - 1), maxMs));
    }
  }
}

/**
 * Flush on the window `online` event and when the page becomes visible.
 * Overlapping triggers share one run. Returns a stop function.
 */
export function startAutoFlush(
  post: (b: SyncBatch) => Promise<void>,
  opts: BackoffOptions & { flushOnStart?: boolean } = {},
): () => void {
  const { flushOnStart = true, ...backoff } = opts;
  let running: Promise<void> | null = null;
  let again = false;
  const trigger = () => {
    if (running) { again = true; return; }
    running = flushWithBackoff(post, backoff)
      .catch(() => {}) // stays queued; next trigger retries
      .finally(() => {
        running = null;
        if (again) { again = false; trigger(); }
      });
  };
  const onVisible = () => { if (document.visibilityState === "visible") trigger(); };
  window.addEventListener("online", trigger);
  document.addEventListener("visibilitychange", onVisible);
  if (flushOnStart && (typeof navigator === "undefined" || navigator.onLine !== false)) trigger();
  return () => {
    window.removeEventListener("online", trigger);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
