"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chunkBatch, emptyBatch, isEmpty, mergeBatch } from "@/lib/sync/coalesce";
import { loadActiveSession, saveWorkout } from "@/lib/sync/localStore";
import { createSyncPoster } from "@/lib/sync/queue";
import type { ActiveWorkout, SyncBatch } from "@/lib/sync/types";
import { abandon, diffWorkout, isStale, lastActivityMs } from "@/lib/workout/session";

const isEnded = (w: ActiveWorkout) => w.session.status === "completed" || w.session.status === "abandoned";

/**
 * The in-progress workout, kept in memory and persisted on EVERY change via the
 * atomic save+enqueue (`saveWorkout`): the background flusher (SyncProvider)
 * uploads it. If IndexedDB is unavailable or a save throws, `storageFailed`
 * turns true (show a banner) and changed rows are POSTed straight to /api/sync,
 * retried on the next change or when the phone comes back online. The in-memory
 * workout is never dropped. Writes are serialized so they land in order.
 */
export function useActiveWorkout() {
  const [workout, setWorkout] = useState<ActiveWorkout | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  /** A stale workout found on load and closed as abandoned. */
  const [staleClosed, setStaleClosed] = useState<ActiveWorkout | null>(null);
  const current = useRef<ActiveWorkout | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const storageOk = useRef(true);
  const unsent = useRef<SyncBatch>(emptyBatch());

  const postUnsent = useCallback(async () => {
    if (isEmpty(unsent.current)) return;
    const post = createSyncPoster();
    const batch = unsent.current;
    try {
      for (const chunk of chunkBatch(batch)) await post(chunk);
      // Keep anything merged in while we were posting.
      if (unsent.current === batch) unsent.current = emptyBatch();
    } catch (e) {
      console.warn("[workout] direct sync failed; will retry", e);
    }
  }, []);

  const persist = useCallback((prev: ActiveWorkout | null, next: ActiveWorkout) => {
    const delta = diffWorkout(prev, next);
    chain.current = chain.current.then(async () => {
      if (storageOk.current) {
        try {
          await saveWorkout(next, delta);
          return;
        } catch (e) {
          console.error("[workout] local save failed; falling back to direct sync", e);
          storageOk.current = false;
          setStorageFailed(true);
          // Earlier rows may never have reached the queue: send the whole workout once.
          unsent.current = mergeBatch(unsent.current, diffWorkout(null, next));
        }
      } else {
        unsent.current = mergeBatch(unsent.current, isEnded(next) ? diffWorkout(null, next) : delta);
      }
      await postUnsent();
    });
  }, [postUnsent]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let w: ActiveWorkout | null = null;
      try {
        w = await loadActiveSession();
      } catch (e) {
        console.error("[workout] local storage unavailable", e);
        storageOk.current = false;
        if (!cancelled) setStorageFailed(true);
      }
      if (cancelled) return;
      if (w && isStale(w, new Date())) {
        // Close it as abandoned at its last activity so its duration stays truthful.
        const closed = abandon(w, new Date(lastActivityMs(w)));
        persist(w, closed);
        setStaleClosed(closed);
        w = null;
      }
      current.current = w;
      setWorkout(w);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [persist]);

  useEffect(() => {
    const onOnline = () => { chain.current = chain.current.then(postUnsent); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [postUnsent]);

  /** Start a new workout (replaces nothing: call only when none is active). */
  const begin = useCallback((w: ActiveWorkout) => {
    current.current = w;
    setWorkout(w);
    persist(null, w);
  }, [persist]);

  /** Apply a pure mutation (e.g. logSet) and persist the changed rows. Returns the new workout. */
  const apply = useCallback((fn: (w: ActiveWorkout) => ActiveWorkout): ActiveWorkout | null => {
    const prev = current.current;
    if (!prev) return null;
    const next = fn(prev);
    if (next === prev) return prev;
    current.current = isEnded(next) ? null : next;
    setWorkout(current.current);
    persist(prev, next);
    return next;
  }, [persist]);

  return { workout, loaded, storageFailed, staleClosed, begin, apply };
}
