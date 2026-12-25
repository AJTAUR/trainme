import type { PlayerState } from "@/lib/workout/player";
import type { ExerciseSnapshot, SessionStatus, TrackingType, WeightUnit } from "@/db/schema";

/**
 * Wire/local row shapes for sync. They mirror the DB columns (camelCase) of
 * `sessions`, `session_exercises` and `session_sets`. Every row carries a
 * client-generated UUID `id` and an ISO-8601 `updatedAt` (last write wins).
 * Timestamps are ISO strings (as sent over JSON and stored in IndexedDB).
 *
 * `sessions.received_at` is deliberately absent: it is set by the server only.
 */
export type SessionRow = {
  id: string;
  status: SessionStatus;
  startedAt: string;
  endedAt: string | null;
  pausedMs: number;
  timezone: string;
  updatedAt: string;
};

export type SessionExerciseRow = {
  id: string;
  sessionId: string;
  position: number;
  snapshot: ExerciseSnapshot;
  trackingType: TrackingType;
  replacedFrom: string | null;
  updatedAt: string;
};

export type SessionSetRow = {
  id: string;
  sessionExerciseId: string;
  setNumber: number;
  targetReps: number | null;
  targetWeight: number | null;
  actualReps: number | null;
  actualWeight: number | null;
  unit: WeightUnit;
  durationSec: number | null;
  distance: number | null;
  completedAt: string | null;
  note: string | null;
  updatedAt: string;
};

export type SyncBatch = {
  sessions: SessionRow[];
  sessionExercises: SessionExerciseRow[];
  sets: SessionSetRow[];
};

export type ActiveWorkout = {
  session: SessionRow;
  exercises: SessionExerciseRow[];
  sets: SessionSetRow[];
  /** Local-only (never synced): template name shown in the runner header. */
  templateName?: string;
  /** Local-only (never synced): the template this workout was started from. */
  templateId?: string;
  /** Local-only (never synced): that template's exercise ids by position, as they were at start. */
  templateExerciseIds?: string[];
  /** Local-only (never synced): when the current pause began (ISO), null when running. */
  pausedAt?: string | null;
  /** Local-only (never synced): where the player is (step, phase, timers), so a reload resumes exactly there. */
  player?: PlayerState;
};

export const SYNC_LIMITS = {
  sessions: 50,
  sessionExercises: 200,
  sets: 500,
} as const;
