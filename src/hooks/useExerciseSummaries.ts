"use client";

import { useEffect, useState } from "react";
import type { ExerciseSummary } from "@/lib/exerciseSearch";

const CHUNK = 50;

/** Thumbnails and muscles for a set of exercise ids (the list endpoint takes at most 60 at a time). */
export function useExerciseSummaries(ids: string[]): Record<string, ExerciseSummary> {
  const [byId, setById] = useState<Record<string, ExerciseSummary>>({});
  const key = [...new Set(ids)].sort().join(",");
  useEffect(() => {
    const wanted = key ? key.split(",") : [];
    let alive = true;
    (async () => {
      for (let i = 0; i < wanted.length; i += CHUNK) {
        try {
          const res = await fetch(`/api/exercises?ids=${wanted.slice(i, i + CHUNK).map(encodeURIComponent).join(",")}&limit=60`);
          if (!res.ok) continue;
          const list = (await res.json()) as ExerciseSummary[];
          if (alive) setById((m) => ({ ...m, ...Object.fromEntries(list.map((e) => [e.id, e])) }));
        } catch { /* thumbnails are optional */ }
      }
    })();
    return () => { alive = false; };
  }, [key]);
  return byId;
}
