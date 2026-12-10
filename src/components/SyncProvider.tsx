"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { onEnqueued } from "@/lib/sync/idb";
import { createSyncPoster, deadCount, deadEntries, pendingCount, retryDead, startAutoFlush } from "@/lib/sync/queue";

export type SyncStatus = {
  /** Rows waiting to upload; null when local storage is unavailable. */
  pending: number | null;
  /** Rows the server rejected (need attention); null when unavailable. */
  dead: number | null;
  refresh: () => void;
  /** Move rejected rows back to the queue and try again. */
  retry: () => Promise<void>;
  /** Download rejected rows as a JSON file. */
  exportDead: () => Promise<void>;
};

const noop = async () => {};
const SyncContext = createContext<SyncStatus>({ pending: null, dead: null, refresh: () => {}, retry: noop, exportDead: noop });

export const useSyncStatus = () => useContext(SyncContext);

const POLL_MS = 3_000;

/**
 * Mounted once at the app root: starts the background sync flusher exactly once
 * (stopped on unmount) and exposes pending/dead counts via useSyncStatus().
 */
export function SyncProvider({ children }: { children: React.ReactNode }) {
  const [counts, setCounts] = useState<{ pending: number | null; dead: number | null }>({ pending: null, dead: null });

  const refresh = useCallback(() => {
    Promise.all([pendingCount(), deadCount()])
      .then(([pending, dead]) => setCounts((c) => (c.pending === pending && c.dead === dead ? c : { pending, dead })))
      .catch(() => setCounts({ pending: null, dead: null }));
  }, []);

  useEffect(() => {
    if (typeof indexedDB === "undefined") return;
    const stop = startAutoFlush(createSyncPoster());
    const off = onEnqueued(refresh);
    // Acks happen inside the flusher without an event, so poll cheaply too.
    const id = setInterval(refresh, POLL_MS);
    refresh();
    return () => { stop(); off(); clearInterval(id); };
  }, [refresh]);

  const retry = useCallback(async () => { await retryDead(); refresh(); }, [refresh]);

  const exportDead = useCallback(async () => {
    const entries = await deadEntries();
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trainme-unsynced-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }, []);

  const value = useMemo(() => ({ ...counts, refresh, retry, exportDead }), [counts, refresh, retry, exportDead]);
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
