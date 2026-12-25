import type { ExerciseSnapshot, SessionStatus, TrackingType, WeightUnit } from "@/db/schema";
import {
  SYNC_LIMITS, type SessionExerciseRow, type SessionRow, type SessionSetRow, type SyncBatch,
} from "./types";

/** Thrown for any malformed or unacceptable sync batch; the route maps it to 400. */
export class SyncValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncValidationError";
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Full ISO-8601 date-time with an explicit offset (Z or ±hh:mm). At most millisecond
// precision: Date truncates beyond that, which would make distinct updatedAt values tie.
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

const STATUSES: readonly SessionStatus[] = ["active", "paused", "completed", "abandoned"];
const TRACKING: readonly TrackingType[] = ["weighted_reps", "bodyweight_reps", "timed", "distance", "assisted"];
const UNITS: readonly WeightUnit[] = ["lb", "kg"];

const MAX_INT = 2_147_483_647;
const MAX_WEIGHT = 99_999; // numeric(8,2) holds < 1e6; anything near that is a client bug
const MAX_REPS = 10_000;
const MAX_DURATION_SEC = 86_400;
const MAX_DISTANCE = 1_000_000;
const MAX_POSITION = 1_000;
const MAX_SET_NUMBER = 1_000;
const MAX_REPEATS = 20;
const MAX_SETS_PER_ROUND = 20;
const MAX_NOTE = 2_000;
const MAX_TEXT = 200;

type Obj = Record<string, unknown>;
const fail = (path: string, what: string): never => {
  throw new SyncValidationError(`${path}: ${what}`);
};
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function uuid(o: Obj, k: string, p: string): string {
  const v = o[k];
  if (typeof v !== "string" || !UUID_RE.test(v)) fail(`${p}.${k}`, "must be a UUID");
  return (v as string).toLowerCase();
}

function isoValid(v: string): boolean {
  const m = ISO_RE.exec(v);
  if (!m) return false;
  const [, , mo, d, h, mi, s] = m.map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || (s ?? 0) > 59) return false;
  return !Number.isNaN(Date.parse(v));
}

function iso(o: Obj, k: string, p: string): string {
  const v = o[k];
  if (typeof v !== "string" || !isoValid(v)) fail(`${p}.${k}`, "must be an ISO-8601 timestamp with offset");
  return v as string;
}

function isoOrNull(o: Obj, k: string, p: string): string | null {
  return o[k] == null ? null : iso(o, k, p);
}

function int(o: Obj, k: string, p: string, min: number, max: number): number {
  const v = o[k];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    fail(`${p}.${k}`, `must be an integer in [${min}, ${max}]`);
  }
  return v as number;
}

function intOrNull(o: Obj, k: string, p: string, min: number, max: number): number | null {
  return o[k] == null ? null : int(o, k, p, min, max);
}

function numOrNull(o: Obj, k: string, p: string, min: number, max: number): number | null {
  const v = o[k];
  if (v == null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
    fail(`${p}.${k}`, `must be a number in [${min}, ${max}]`);
  }
  return v as number;
}

function oneOf<T extends string>(o: Obj, k: string, p: string, allowed: readonly T[]): T {
  const v = o[k];
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) {
    fail(`${p}.${k}`, `must be one of ${allowed.join("|")}`);
  }
  return v as T;
}

function str(v: unknown, p: string, min: number, max: number): string {
  if (typeof v !== "string" || v.length < min || v.length > max) fail(p, `must be a string of length ${min}-${max}`);
  return v as string;
}

function strOrNull(o: Obj, k: string, p: string, max: number): string | null {
  return o[k] == null ? null : str(o[k], `${p}.${k}`, 0, max);
}

function timezone(o: Obj, k: string, p: string): string {
  const v = str(o[k], `${p}.${k}`, 1, 64);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: v });
  } catch {
    fail(`${p}.${k}`, "must be a valid IANA time zone");
  }
  return v;
}

function strArray(v: unknown, p: string, maxLen: number, maxItem: number): string[] {
  if (!Array.isArray(v) || v.length > maxLen) fail(p, `must be an array of at most ${maxLen} strings`);
  return (v as unknown[]).map((x, i) => str(x, `${p}[${i}]`, 0, maxItem));
}

function snapshot(o: Obj, k: string, p: string): ExerciseSnapshot {
  const v = o[k];
  const path = `${p}.${k}`;
  if (!isObj(v)) return fail(path, "must be an object");
  const out: ExerciseSnapshot = {
    name: str(v.name, `${path}.name`, 1, MAX_TEXT),
    muscles: strArray(v.muscles, `${path}.muscles`, 50, MAX_TEXT),
    media: strArray(v.media, `${path}.media`, 20, 2_000),
  };
  // Optional fields (added later); omitted when absent so older rows round-trip unchanged.
  if (v.exerciseId !== undefined) out.exerciseId = str(v.exerciseId, `${path}.exerciseId`, 1, MAX_TEXT);
  if (v.mediaUrl !== undefined) out.mediaUrl = strOrNull(v, "mediaUrl", path, 2_000);
  if (v.targetDurationSec !== undefined) out.targetDurationSec = int(v, "targetDurationSec", path, 0, MAX_DURATION_SEC);
  if (v.targetDurationsSec !== undefined) {
    const list = v.targetDurationsSec;
    if (!Array.isArray(list) || list.length > MAX_SETS_PER_ROUND) fail(`${path}.targetDurationsSec`, `must be an array of at most ${MAX_SETS_PER_ROUND} integers`);
    out.targetDurationsSec = (list as unknown[]).map((sec) => int({ sec }, "sec", `${path}.targetDurationsSec`, 0, MAX_DURATION_SEC));
  }
  if (v.section !== undefined) out.section = str(v.section, `${path}.section`, 1, MAX_TEXT);
  if (v.sectionPosition !== undefined) out.sectionPosition = int(v, "sectionPosition", path, 0, MAX_POSITION);
  if (v.sectionRepeats !== undefined) out.sectionRepeats = int(v, "sectionRepeats", path, 1, MAX_REPEATS);
  if (v.setsPerRound !== undefined) out.setsPerRound = int(v, "setsPerRound", path, 1, MAX_SETS_PER_ROUND);
  if (v.note !== undefined) out.note = str(v.note, `${path}.note`, 0, MAX_NOTE);
  return out;
}

function rows(input: Obj, key: keyof SyncBatch, max: number): Obj[] {
  const v = input[key];
  if (v === undefined) return [];
  if (!Array.isArray(v)) fail(key, "must be an array");
  const arr = v as unknown[];
  if (arr.length > max) fail(key, `at most ${max} rows per batch (got ${arr.length})`);
  return arr.map((r, i) => (isObj(r) ? r : fail(`${key}[${i}]`, "must be an object")));
}

function parseSession(o: Obj, p: string): SessionRow {
  return {
    id: uuid(o, "id", p),
    status: oneOf(o, "status", p, STATUSES),
    startedAt: iso(o, "startedAt", p),
    endedAt: isoOrNull(o, "endedAt", p),
    pausedMs: int(o, "pausedMs", p, 0, MAX_INT),
    timezone: timezone(o, "timezone", p),
    updatedAt: iso(o, "updatedAt", p),
  };
}

function parseExercise(o: Obj, p: string): SessionExerciseRow {
  return {
    id: uuid(o, "id", p),
    sessionId: uuid(o, "sessionId", p),
    position: int(o, "position", p, 0, MAX_POSITION),
    snapshot: snapshot(o, "snapshot", p),
    trackingType: oneOf(o, "trackingType", p, TRACKING),
    replacedFrom: strOrNull(o, "replacedFrom", p, MAX_TEXT),
    updatedAt: iso(o, "updatedAt", p),
  };
}

function parseSet(o: Obj, p: string): SessionSetRow {
  return {
    id: uuid(o, "id", p),
    sessionExerciseId: uuid(o, "sessionExerciseId", p),
    setNumber: int(o, "setNumber", p, 1, MAX_SET_NUMBER),
    targetReps: intOrNull(o, "targetReps", p, 0, MAX_REPS),
    targetWeight: numOrNull(o, "targetWeight", p, 0, MAX_WEIGHT),
    actualReps: intOrNull(o, "actualReps", p, 0, MAX_REPS),
    actualWeight: numOrNull(o, "actualWeight", p, 0, MAX_WEIGHT),
    unit: oneOf(o, "unit", p, UNITS),
    durationSec: intOrNull(o, "durationSec", p, 0, MAX_DURATION_SEC),
    distance: numOrNull(o, "distance", p, 0, MAX_DISTANCE),
    completedAt: isoOrNull(o, "completedAt", p),
    note: strOrNull(o, "note", p, MAX_NOTE),
    updatedAt: iso(o, "updatedAt", p),
  };
}

/**
 * Pure shape validation of an untrusted sync payload. Builds fresh objects
 * field by field, so unknown keys (e.g. a client-sent `userId`) are dropped.
 */
export function parseSyncBatch(input: unknown): SyncBatch {
  if (!isObj(input)) return fail("batch", "must be an object");
  return {
    sessions: rows(input, "sessions", SYNC_LIMITS.sessions).map((r, i) => parseSession(r, `sessions[${i}]`)),
    sessionExercises: rows(input, "sessionExercises", SYNC_LIMITS.sessionExercises)
      .map((r, i) => parseExercise(r, `sessionExercises[${i}]`)),
    sets: rows(input, "sets", SYNC_LIMITS.sets).map((r, i) => parseSet(r, `sets[${i}]`)),
  };
}
