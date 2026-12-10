import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { sessionExercises, sessionSets, sessions, type WeightUnit } from "@/db/schema";
import { previousPerformance, type SetSummary } from "./session";

export type LastSet = {
  setNumber: number;
  actualReps: number | null;
  actualWeight: number | null;
  unit: WeightUnit;
  durationSec: number | null;
};

/**
 * Logged sets (completedAt set) of the most recent COMPLETED session that
 * included `exerciseId` (matched on the snapshot's exerciseId). Abandoned and
 * in-progress sessions never count.
 */
export async function lastSets(db: Db, exerciseId: string): Promise<LastSet[]> {
  // Single user: the full logged history of one exercise is small, so fetch it
  // and let previousPerformance pick the latest session (one rule, one place).
  const rows = await db
    .select({
      sessionId: sessions.id, startedAt: sessions.startedAt, setNumber: sessionSets.setNumber,
      actualReps: sessionSets.actualReps, actualWeight: sessionSets.actualWeight,
      unit: sessionSets.unit, durationSec: sessionSets.durationSec,
    })
    .from(sessionSets)
    .innerJoin(sessionExercises, eq(sessionSets.sessionExerciseId, sessionExercises.id))
    .innerJoin(sessions, eq(sessionExercises.sessionId, sessions.id))
    .where(and(
      eq(sessions.status, "completed"),
      sql`${sessionExercises.snapshot}->>'exerciseId' = ${exerciseId}`,
      isNotNull(sessionSets.completedAt),
    ));
  const history: SetSummary[] = rows.map((r) => ({ ...r, startedAt: r.startedAt.toISOString(), exerciseId }));
  return previousPerformance(history, exerciseId).map((s) => ({
    setNumber: s.setNumber, actualReps: s.actualReps, actualWeight: s.actualWeight, unit: s.unit, durationSec: s.durationSec,
  }));
}
