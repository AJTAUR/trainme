import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import type { Db } from "@/db/client";
import { sessionExercises, sessionSets, sessions, scheduleOverrides, scheduleVersions } from "@/db/schema";
import type { SessionStatus, TrackingType, WeightUnit } from "@/db/schema";
import { computeStreak, type StreakResult } from "@/lib/streak";
import { addDays, localDate } from "@/lib/schedule";
import type { OwnerContext } from "./ownerContext";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getStreak(db: Db, ctx: OwnerContext): Promise<StreakResult> {
  // Only the columns the streak needs: it keeps working while a database update is pending.
  const versions = await db.select({ effectiveFrom: scheduleVersions.effectiveFrom, weekdays: scheduleVersions.weekdays }).from(scheduleVersions);
  const overrides = await db.select({ date: scheduleOverrides.date, scheduled: scheduleOverrides.scheduled }).from(scheduleOverrides);
  const done = await db.select().from(sessions).where(eq(sessions.status, "completed"));
  return computeStreak({
    today: ctx.today, versions, overrides,
    sessions: done.map((s) => ({ id: s.id, startedAt: s.startedAt.toISOString(), timezone: s.timezone })),
  });
}

export type SessionListItem = {
  id: string; status: SessionStatus; startedAt: string; endedAt: string | null; pausedMs: number; timezone: string;
  durationMs: number | null; setCount: number; exerciseNames: string[];
};

const durationOf = (s: { startedAt: Date; endedAt: Date | null; pausedMs: number }) =>
  s.endedAt ? Math.max(0, s.endedAt.getTime() - s.startedAt.getTime() - s.pausedMs) : null;

export async function listSessions(db: Db, page: { limit: number; offset: number }): Promise<SessionListItem[]> {
  const rows = await db.select().from(sessions).orderBy(desc(sessions.startedAt)).limit(page.limit).offset(page.offset);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const exs = await db.select().from(sessionExercises).where(inArray(sessionExercises.sessionId, ids));
  const sets = exs.length
    ? await db.select({ sid: sessionSets.sessionExerciseId, completedAt: sessionSets.completedAt }).from(sessionSets)
        .where(inArray(sessionSets.sessionExerciseId, exs.map((e) => e.id)))
    : [];
  const doneByEx = new Map<string, number>();
  for (const s of sets) if (s.completedAt) doneByEx.set(s.sid, (doneByEx.get(s.sid) ?? 0) + 1);
  return rows.map((r) => {
    const mine = orderRows(exs.filter((e) => e.sessionId === r.id));
    return {
      id: r.id, status: r.status, startedAt: r.startedAt.toISOString(), endedAt: r.endedAt?.toISOString() ?? null,
      pausedMs: r.pausedMs, timezone: r.timezone, durationMs: durationOf(r),
      setCount: mine.reduce((n, e) => n + (doneByEx.get(e.id) ?? 0), 0),
      exerciseNames: [...new Set(mine.map((e) => e.snapshot.name))],
    };
  });
}

type ExRow = typeof sessionExercises.$inferSelect;

/**
 * Display order: by position; rows sharing a position follow the replacedFrom
 * chain (the row that replaced nothing first, then the row replacing it, ...).
 */
function orderRows(rows: ExRow[]): ExRow[] {
  const out: ExRow[] = [];
  const positions = [...new Set(rows.map((r) => r.position))].sort((a, b) => a - b);
  for (const p of positions) {
    const group = rows.filter((r) => r.position === p);
    const exId = (r: ExRow) => r.snapshot.exerciseId ?? r.snapshot.name;
    const remaining = [...group];
    let cur = remaining.find((r) => r.replacedFrom === null || !group.some((o) => o !== r && exId(o) === r.replacedFrom)) ?? remaining[0];
    while (cur) {
      remaining.splice(remaining.indexOf(cur), 1);
      out.push(cur);
      const from = exId(cur);
      cur = remaining.find((r) => r.replacedFrom === from) ?? remaining[0];
    }
  }
  return out;
}

export type SessionDetail = {
  id: string; status: SessionStatus; startedAt: string; endedAt: string | null; pausedMs: number; timezone: string;
  durationMs: number | null;
  exercises: {
    id: string; position: number; name: string; trackingType: TrackingType; swappedOut: boolean; label: string;
    sets: { setNumber: number; actualReps: number | null; actualWeight: number | null; unit: WeightUnit; durationSec: number | null; distance: number | null }[];
  }[];
};

export async function getSessionDetail(db: Db, id: string): Promise<SessionDetail | null> {
  if (!UUID_RE.test(id)) return null;
  const [s] = await db.select().from(sessions).where(eq(sessions.id, id)).limit(1);
  if (!s) return null;
  const exs = orderRows(await db.select().from(sessionExercises).where(eq(sessionExercises.sessionId, id)));
  const sets = exs.length
    ? await db.select().from(sessionSets).where(inArray(sessionSets.sessionExerciseId, exs.map((e) => e.id)))
    : [];
  return {
    id: s.id, status: s.status, startedAt: s.startedAt.toISOString(), endedAt: s.endedAt?.toISOString() ?? null,
    pausedMs: s.pausedMs, timezone: s.timezone, durationMs: durationOf(s),
    exercises: exs.map((e, i) => {
      const mine = sets.filter((x) => x.sessionExerciseId === e.id && x.completedAt !== null).sort((a, b) => a.setNumber - b.setNumber);
      // swapped out = a later row at the same position replaced this one
      const swappedOut = exs[i + 1]?.position === e.position;
      return {
        id: e.id, position: e.position, name: e.snapshot.name, trackingType: e.trackingType, swappedOut,
        label: swappedOut ? `${e.snapshot.name} — ${mine.length} ${mine.length === 1 ? "set" : "sets"} done` : e.snapshot.name,
        sets: mine.map((x) => ({
          setNumber: x.setNumber, actualReps: x.actualReps, actualWeight: x.actualWeight, unit: x.unit,
          durationSec: x.durationSec, distance: x.distance,
        })),
      };
    }),
  };
}

export async function deleteSession(db: Db, id: string): Promise<boolean> {
  if (!UUID_RE.test(id)) return false;
  const deleted = await db.delete(sessions).where(eq(sessions.id, id)).returning({ id: sessions.id });
  return deleted.length > 0;
}

export async function getMonthCalendar(db: Db, month: string): Promise<{ completed: string[]; abandoned: string[] }> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("month must be YYYY-MM");
  const first = `${month}-01`;
  // Window wide enough for any timezone offset; the local date decides membership.
  const from = new Date(`${addDays(first, -2)}T00:00:00Z`);
  const to = new Date(`${addDays(first, 34)}T00:00:00Z`);
  const rows = await db.select().from(sessions).where(and(gte(sessions.startedAt, from), lt(sessions.startedAt, to)));
  const completed = new Set<string>();
  const abandoned = new Set<string>();
  for (const r of rows) {
    const d = localDate(r.startedAt.toISOString(), r.timezone);
    if (!d.startsWith(month)) continue;
    if (r.status === "completed") completed.add(d);
    else if (r.status === "abandoned") abandoned.add(d);
  }
  return { completed: [...completed].sort(), abandoned: [...abandoned].sort() };
}
