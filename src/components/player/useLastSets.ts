"use client";

import { useEffect, useState } from "react";
import type { LastSet } from "@/lib/workout/lastSets";

/** "Last time" sets, fetched once per exercise id (offline: simply none). */
export function useLastSets(exerciseIds: string[]): Record<string, LastSet[]> {
  const [byId, setById] = useState<Record<string, LastSet[]>>({});
  const key = [...new Set(exerciseIds)].sort().join(",");
  useEffect(() => {
    let cancelled = false;
    for (const id of key ? key.split(",") : []) {
      if (byId[id]) continue;
      fetch(`/api/history/last-sets?exerciseId=${encodeURIComponent(id)}`)
        .then((r) => (r.ok ? (r.json() as Promise<LastSet[]>) : Promise.reject(new Error(String(r.status)))))
        .then((sets) => { if (!cancelled) setById((m) => ({ ...m, [id]: sets })); })
        .catch(() => { /* offline: no "last time" */ });
    }
    return () => { cancelled = true; };
    // byId is read only to skip ids already fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return byId;
}
