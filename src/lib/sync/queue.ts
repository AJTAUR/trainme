import { chunkBatch, halve, isEmpty, rowCount, subtractPosted } from "./coalesce";
import { coalesceInto, getLocalDb, notifyEnqueued, onEnqueued, type DeadEntry } from "./idb";
import type { SyncBatch } from "./types";

export type { DeadEntry } from "./idb";

/** HTTP statuses meaning "this payload will never be accepted": quarantine, don't retry. */
export const PERMANENT_STATUSES: ReadonlySet<number> = new Set([400, 413, 422]);

/**
 * Thrown by a `post` callback when the server rejected the batch itself (not a
 * transient failure). Anything else a `post` throws is treated as retryable
 * (network errors, 5xx, 429, 401/403).
 */
export class PermanentSyncError extends Error {
  constructor(readonly status: number, detail = "") {
    super(`sync rejected: HTTP ${status}${detail ? ` ${detail}` : ""}`);
    this.name = "PermanentSyncError";
  }
}

export type Post = (b: SyncBatch) => Promise<void>;

/** Production `post`: POST JSON to /api/sync and classify the response. */
export function createSyncPoster(
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response> = (i, init) => fetch(i, init),
  url = "/api/sync",
): Post {
  return async (batch) => {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(batch),
      credentials: "same-origin",
    });
    if (res.ok && !res.redirected) return;
    if (PERMANENT_STATUSES.has(res.status)) {
      throw new PermanentSyncError(res.status, (await res.text().catch(() => "")).slice(0, 500));
    }
    throw new Error(`sync failed: HTTP ${res.status}${res.redirected ? " (redirected)" : ""}`);
  };
}

/**
 * Queue a batch for upload. Coalesces into the newest pending entry (latest
 * updatedAt per id), so a long offline session does not grow the queue.
 */
export async function enqueue(batch: SyncBatch): Promise<void> {
  if (isEmpty(batch)) return;
  const db = await getLocalDb();
  const tx = db.transaction("pending", "readwrite");
  await coalesceInto(tx.store, batch);
  await tx.done;
  notifyEnqueued();
}

/** Pending batches in FIFO order (for diagnostics/tests). */
export async function pendingBatches(): Promise<SyncBatch[]> {
  const db = await getLocalDb();
  return db.getAll("pending");
}

/** Number of rows not yet accepted by the server ("not synced" indicator). */
export async function pendingCount(): Promise<number> {
  return (await pendingBatches()).reduce((n, b) => n + rowCount(b), 0);
}

/** Rows the server permanently rejected (kept for diagnostics/export). */
export async function deadEntries(): Promise<DeadEntry[]> {
  const db = await getLocalDb();
  return db.getAll("dead");
}

export async function deadCount(): Promise<number> {
  return (await deadEntries()).reduce((n, d) => n + rowCount(d.batch), 0);
}

/**
 * Moves every quarantined row back into the pending queue (one transaction) so
 * the next flush retries it. Returns the number of rows moved.
 */
export async function retryDead(): Promise<number> {
  const db = await getLocalDb();
  const tx = db.transaction(["pending", "dead"], "readwrite");
  const dead = tx.objectStore("dead");
  const entries = await dead.getAll();
  let rows = 0;
  for (const d of entries) {
    await coalesceInto(tx.objectStore("pending"), d.batch);
    rows += rowCount(d.batch);
  }
  await dead.clear();
  await tx.done;
  if (rows) notifyEnqueued();
  return rows;
}

/** Remove the exact posted row versions from pending entry `key` (rows re-enqueued meanwhile stay). */
async function ack(key: number, posted: SyncBatch): Promise<void> {
  const db = await getLocalDb();
  const tx = db.transaction("pending", "readwrite");
  const current = await tx.store.get(key);
  if (current) {
    const rest = subtractPosted(current, posted);
    if (isEmpty(rest)) await tx.store.delete(key);
    else await tx.store.put(rest, key);
  }
  await tx.done;
}

/** Move a rejected row from pending to the dead store, atomically. */
async function quarantine(key: number, rejected: SyncBatch, err: PermanentSyncError): Promise<void> {
  const db = await getLocalDb();
  const tx = db.transaction(["pending", "dead"], "readwrite");
  const pending = tx.objectStore("pending");
  const current = await pending.get(key);
  if (current) {
    const rest = subtractPosted(current, rejected);
    if (isEmpty(rest)) await pending.delete(key);
    else await pending.put(rest, key);
  }
  await tx.objectStore("dead").add({ batch: rejected, error: err.message, failedAt: new Date().toISOString() });
  await tx.done;
  console.error("[sync] row rejected by server and quarantined", err.message, rejected);
}

/** Post a chunk; on a permanent rejection bisect until only the bad rows are parked. */
async function postChunk(key: number, chunk: SyncBatch, post: Post): Promise<void> {
  try {
    await post(chunk);
  } catch (e) {
    if (!(e instanceof PermanentSyncError)) throw e; // retryable: leave queued
    if (rowCount(chunk) <= 1) return quarantine(key, chunk, e);
    const [a, b] = halve(chunk);
    await postChunk(key, a, post);
    await postChunk(key, b, post);
    return;
  }
  await ack(key, chunk);
}

/**
 * Post queued batches in order, split into server-sized chunks (parents first).
 * Each chunk is removed only after `post` resolves. A retryable failure stops
 * the flush, leaves the remainder queued and rethrows. A PermanentSyncError is
 * bisected: valid rows sync, bad rows move to the dead store, flushing continues.
 * Schedules no timers.
 */
export async function flush(post: Post): Promise<void> {
  const db = await getLocalDb();
  const keys = await db.getAllKeys("pending");
  for (const key of keys) {
    const batch = await db.get("pending", key);
    if (!batch) continue;
    if (isEmpty(batch)) { await ack(key, batch); continue; }
    for (const chunk of chunkBatch(batch)) await postChunk(key, chunk, post);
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
  post: Post,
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

export type AutoFlushOptions = BackoffOptions & {
  /** Flush immediately when started (if not known to be offline). Default true. */
  flushOnStart?: boolean;
  /** Flush after every enqueue / save. Default true. */
  flushOnEnqueue?: boolean;
  /** Slow periodic retry while rows are pending. Default 30 s. */
  intervalMs?: number;
  setInterval?: (cb: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
};

/**
 * Keeps the queue draining: flushes on the window `online` event, when the page
 * becomes visible, after each enqueue, and on a slow periodic tick while rows
 * are pending (so syncing resumes after backoff gives up). Overlapping triggers
 * share one run. Returns a stop function.
 */
export function startAutoFlush(post: Post, opts: AutoFlushOptions = {}): () => void {
  const {
    flushOnStart = true, flushOnEnqueue = true, intervalMs = 30_000,
    setInterval: setIntervalFn = (cb, ms) => globalThis.setInterval(cb, ms),
    clearInterval: clearIntervalFn = (h) => globalThis.clearInterval(h as ReturnType<typeof setInterval>),
    ...backoff
  } = opts;
  let stopped = false;
  let running: Promise<void> | null = null;
  let again = false;
  const trigger = () => {
    if (stopped) return;
    if (running) { again = true; return; }
    running = flushWithBackoff(post, backoff)
      .catch((e) => { console.warn("[sync] flush failed; will retry", e); })
      .finally(() => {
        running = null;
        if (again) { again = false; trigger(); }
      });
  };
  const onVisible = () => { if (document.visibilityState === "visible") trigger(); };
  const tick = () => {
    if (stopped || running) return;
    pendingCount().then((n) => { if (n > 0) trigger(); }).catch(() => {});
  };
  window.addEventListener("online", trigger);
  document.addEventListener("visibilitychange", onVisible);
  const unsubscribe = flushOnEnqueue ? onEnqueued(trigger) : () => {};
  const timer = setIntervalFn(tick, intervalMs);
  if (flushOnStart && (typeof navigator === "undefined" || navigator.onLine !== false)) trigger();
  return () => {
    stopped = true;
    window.removeEventListener("online", trigger);
    document.removeEventListener("visibilitychange", onVisible);
    unsubscribe();
    clearIntervalFn(timer);
  };
}
