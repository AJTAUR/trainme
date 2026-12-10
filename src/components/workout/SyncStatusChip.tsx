"use client";

import { useSyncStatus } from "@/components/SyncProvider";

const chip = "inline-flex min-h-8 items-center rounded-full px-3 text-xs font-semibold";
const action = "min-h-11 rounded-lg border border-slate-600 px-3 text-sm font-semibold";

/**
 * "Synced" / "N waiting to sync" / "M need attention" (+ Retry and Export).
 * `pendingLabel` replaces the "N waiting to sync" text (Home uses a plain-language one).
 */
export function SyncStatusChip({ pendingLabel }: { pendingLabel?: string } = {}) {
  const { pending, dead, retry, exportDead } = useSyncStatus();
  if (pending === null || dead === null) return <span className={`${chip} bg-slate-700 text-slate-300`}>Sync unavailable</span>;
  if (dead > 0) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span role="status" className={`${chip} bg-red-900 text-red-100`}>{dead} need attention</span>
        <button type="button" onClick={() => void retry()} className={action}>Retry</button>
        <button type="button" onClick={() => void exportDead()} className={action}>Export</button>
      </div>
    );
  }
  if (pending > 0) return <span role="status" className={`${chip} bg-amber-900 text-amber-100`}>{pendingLabel ?? `${pending} waiting to sync`}</span>;
  return <span role="status" className={`${chip} bg-emerald-900 text-emerald-100`}>Synced</span>;
}
