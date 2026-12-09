import { inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { sessionExercises, sessionSets, sessions } from "@/db/schema";
import type { SyncBatch } from "./types";
import { SyncValidationError } from "./validate";

/** Collapse duplicate ids inside one batch, keeping the newest `updatedAt`. */
export function latestById<T extends { id: string; updatedAt: string }>(rows: T[]): T[] {
  const m = new Map<string, T>();
  for (const r of rows) {
    const prev = m.get(r.id);
    if (!prev || Date.parse(r.updatedAt) > Date.parse(prev.updatedAt)) m.set(r.id, r);
  }
  return [...m.values()];
}

const d = (s: string) => new Date(s);
const dOrNull = (s: string | null) => (s == null ? null : new Date(s));

/** Throws SyncValidationError if any referenced parent id is neither in the batch nor in the DB. */
async function assertParentsExist(
  db: Db,
  label: string,
  wanted: string[],
  inBatch: Set<string>,
  lookup: (ids: string[]) => Promise<{ id: string }[]>,
): Promise<void> {
  const missing = [...new Set(wanted.filter((id) => !inBatch.has(id)))];
  if (missing.length === 0) return;
  const found = new Set((await lookup(missing)).map((r) => r.id));
  const unknown = missing.filter((id) => !found.has(id));
  if (unknown.length) throw new SyncValidationError(`unknown ${label}: ${unknown.join(", ")}`);
}

/**
 * Idempotent upsert of a sync batch, keyed by client UUIDs.
 *
 * - Last write wins: an existing row is overwritten only when the incoming
 *   `updatedAt` is strictly newer than the stored one (older/equal = no-op).
 * - Client timestamps (`startedAt`, `endedAt`, `completedAt`) are stored as sent.
 * - `sessions.received_at` is the server time of the FIRST sync and is kept afterwards.
 * - Parent references are checked up front so an orphan is a 400, not an FK 500.
 *
 * The production driver (neon-http) has no interactive transactions, so this
 * runs sequential single-statement upserts ordered parents before children.
 * Each statement is idempotent, so a partial failure is repaired by a retry
 * of the same (still queued) batch.
 */
export async function applySync(db: Db, batch: SyncBatch, receivedAt: Date): Promise<void> {
  const sess = latestById(batch.sessions);
  const exs = latestById(batch.sessionExercises);
  const sets = latestById(batch.sets);

  await assertParentsExist(
    db, "sessionId", exs.map((e) => e.sessionId), new Set(sess.map((s) => s.id)),
    (ids) => db.select({ id: sessions.id }).from(sessions).where(inArray(sessions.id, ids)),
  );
  await assertParentsExist(
    db, "sessionExerciseId", sets.map((s) => s.sessionExerciseId), new Set(exs.map((e) => e.id)),
    (ids) => db.select({ id: sessionExercises.id }).from(sessionExercises).where(inArray(sessionExercises.id, ids)),
  );

  if (sess.length) {
    await db.insert(sessions)
      .values(sess.map((s) => ({
        id: s.id, status: s.status, startedAt: d(s.startedAt), endedAt: dOrNull(s.endedAt),
        pausedMs: s.pausedMs, timezone: s.timezone, receivedAt, updatedAt: d(s.updatedAt),
      })))
      .onConflictDoUpdate({
        target: sessions.id,
        set: {
          status: sql`excluded.status`,
          startedAt: sql`excluded.started_at`,
          endedAt: sql`excluded.ended_at`,
          pausedMs: sql`excluded.paused_ms`,
          timezone: sql`excluded.timezone`,
          receivedAt: sql`coalesce("sessions"."received_at", excluded.received_at)`,
          updatedAt: sql`excluded.updated_at`,
        },
        setWhere: sql`excluded.updated_at > "sessions"."updated_at"`,
      });
  }

  if (exs.length) {
    await db.insert(sessionExercises)
      .values(exs.map((e) => ({
        id: e.id, sessionId: e.sessionId, position: e.position, snapshot: e.snapshot,
        trackingType: e.trackingType, replacedFrom: e.replacedFrom, updatedAt: d(e.updatedAt),
      })))
      .onConflictDoUpdate({
        target: sessionExercises.id,
        set: {
          sessionId: sql`excluded.session_id`,
          position: sql`excluded.position`,
          snapshot: sql`excluded.snapshot`,
          trackingType: sql`excluded.tracking_type`,
          replacedFrom: sql`excluded.replaced_from`,
          updatedAt: sql`excluded.updated_at`,
        },
        setWhere: sql`excluded.updated_at > "session_exercises"."updated_at"`,
      });
  }

  if (sets.length) {
    await db.insert(sessionSets)
      .values(sets.map((s) => ({
        id: s.id, sessionExerciseId: s.sessionExerciseId, setNumber: s.setNumber,
        targetReps: s.targetReps, targetWeight: s.targetWeight, actualReps: s.actualReps,
        actualWeight: s.actualWeight, unit: s.unit, durationSec: s.durationSec, distance: s.distance,
        completedAt: dOrNull(s.completedAt), note: s.note, updatedAt: d(s.updatedAt),
      })))
      .onConflictDoUpdate({
        target: sessionSets.id,
        set: {
          sessionExerciseId: sql`excluded.session_exercise_id`,
          setNumber: sql`excluded.set_number`,
          targetReps: sql`excluded.target_reps`,
          targetWeight: sql`excluded.target_weight`,
          actualReps: sql`excluded.actual_reps`,
          actualWeight: sql`excluded.actual_weight`,
          unit: sql`excluded.unit`,
          durationSec: sql`excluded.duration_sec`,
          distance: sql`excluded.distance`,
          completedAt: sql`excluded.completed_at`,
          note: sql`excluded.note`,
          updatedAt: sql`excluded.updated_at`,
        },
        setWhere: sql`excluded.updated_at > "session_sets"."updated_at"`,
      });
  }
}
