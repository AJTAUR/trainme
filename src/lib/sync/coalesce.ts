import { SYNC_LIMITS, type SyncBatch } from "./types";

type Row = { id: string; updatedAt: string };
export const KINDS = ["sessions", "sessionExercises", "sets"] as const;

export const emptyBatch = (): SyncBatch => ({ sessions: [], sessionExercises: [], sets: [] });
export const rowCount = (b: SyncBatch) => b.sessions.length + b.sessionExercises.length + b.sets.length;
export const isEmpty = (b: SyncBatch) => rowCount(b) === 0;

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

export function mergeBatch(a: SyncBatch, b: SyncBatch): SyncBatch {
  return {
    sessions: mergeRows(a.sessions, b.sessions),
    sessionExercises: mergeRows(a.sessionExercises, b.sessionExercises),
    sets: mergeRows(a.sets, b.sets),
  };
}

/** Remove from `stored` exactly the row versions in `posted` (same id AND updatedAt). */
export function subtractPosted(stored: SyncBatch, posted: SyncBatch): SyncBatch {
  const out = emptyBatch() as Record<(typeof KINDS)[number], Row[]>;
  for (const k of KINDS) {
    const sent = new Map((posted[k] as Row[]).map((r) => [r.id, r.updatedAt]));
    out[k] = (stored[k] as Row[]).filter((r) => sent.get(r.id) !== r.updatedAt);
  }
  return out as SyncBatch;
}

/**
 * Split into server-sized chunks (SYNC_LIMITS): all session chunks first, then
 * exercises, then sets, so parents always reach the server before children.
 */
export function chunkBatch(b: SyncBatch): SyncBatch[] {
  const out: SyncBatch[] = [];
  for (const k of KINDS) {
    const rows = b[k] as Row[];
    for (let i = 0; i < rows.length; i += SYNC_LIMITS[k]) {
      const c = emptyBatch();
      (c[k] as Row[]) = rows.slice(i, i + SYNC_LIMITS[k]);
      out.push(c);
    }
  }
  return out;
}

/** Split a batch into two halves by row count, preserving parent-before-child order. */
export function halve(b: SyncBatch): [SyncBatch, SyncBatch] {
  const flat = KINDS.flatMap((k) => (b[k] as Row[]).map((r) => [k, r] as const));
  const mid = Math.ceil(flat.length / 2);
  const build = (part: typeof flat) => {
    const c = emptyBatch() as Record<(typeof KINDS)[number], Row[]>;
    for (const [k, r] of part) c[k].push(r);
    return c as SyncBatch;
  };
  return [build(flat.slice(0, mid)), build(flat.slice(mid))];
}
