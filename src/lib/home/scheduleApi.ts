import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { scheduleOverrides, scheduleVersions } from "@/db/schema";
import { isScheduled, validateScheduleChange, type Override, type ScheduleVersion } from "@/lib/schedule";
import type { OwnerContext } from "./ownerContext";

export class ScheduleError extends Error {}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkDate(date: unknown): asserts date is string {
  if (typeof date !== "string" || !DATE_RE.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw new ScheduleError("date must be a valid YYYY-MM-DD");
  }
}

function checkNotPast(date: string, ctx: OwnerContext) {
  const v = validateScheduleChange({ date }, ctx.today);
  if (!v.ok) throw new ScheduleError(v.reason ?? "Invalid date");
}

export async function getSchedule(db: Db, ctx: OwnerContext) {
  const versions: ScheduleVersion[] = (await db.select().from(scheduleVersions).orderBy(scheduleVersions.effectiveFrom))
    .map((v) => ({ effectiveFrom: v.effectiveFrom, weekdays: v.weekdays }));
  const overrides: Override[] = (await db.select().from(scheduleOverrides).orderBy(scheduleOverrides.date))
    .map((o) => ({ date: o.date, scheduled: o.scheduled }));
  return { versions, overrides, today: ctx.today, timezone: ctx.timezone };
}

/** New version effective today (updated in place if one already starts today). Earlier versions are never touched. */
export async function setWeekdays(db: Db, weekdays: unknown, ctx: OwnerContext): Promise<void> {
  if (
    !Array.isArray(weekdays) || weekdays.length === 0 ||
    !weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
    new Set(weekdays).size !== weekdays.length
  ) {
    throw new ScheduleError("weekdays must be a non-empty list of distinct days 0-6");
  }
  const days = [...(weekdays as number[])].sort((a, b) => a - b);
  const [existing] = await db.select().from(scheduleVersions).where(eq(scheduleVersions.effectiveFrom, ctx.today)).limit(1);
  if (existing) await db.update(scheduleVersions).set({ weekdays: days }).where(eq(scheduleVersions.id, existing.id));
  else await db.insert(scheduleVersions).values({ effectiveFrom: ctx.today, weekdays: days });
}

export async function setOverride(db: Db, o: { date: unknown; scheduled: unknown }, ctx: OwnerContext): Promise<void> {
  checkDate(o.date);
  if (typeof o.scheduled !== "boolean") throw new ScheduleError("scheduled must be a boolean");
  checkNotPast(o.date, ctx);
  await db.insert(scheduleOverrides).values({ date: o.date, scheduled: o.scheduled })
    .onConflictDoUpdate({ target: scheduleOverrides.date, set: { scheduled: o.scheduled } });
}

export async function removeOverride(db: Db, date: unknown, ctx: OwnerContext): Promise<void> {
  checkDate(date);
  checkNotPast(date, ctx);
  await db.delete(scheduleOverrides).where(eq(scheduleOverrides.date, date));
}

/** The second step of a move failed: the target day was added but the source day was not removed. */
export class PartialMoveError extends Error {}

/**
 * Moves a workout day in one request. Neon-http has no transactions, so the
 * ADD of the target is written first and the REMOVE of the source second: a
 * failure in between leaves an extra scheduled day, never a lost one.
 */
export async function moveWorkout(
  db: Db,
  move: { from: unknown; to: unknown },
  ctx: OwnerContext,
  opts: { writeOverride?: typeof setOverride } = {},
): Promise<void> {
  const write = opts.writeOverride ?? setOverride;
  const { from, to } = move;
  checkDate(from);
  checkDate(to);
  checkNotPast(from, ctx);
  checkNotPast(to, ctx);
  if (from === to) throw new ScheduleError("Choose a different day");
  const { versions, overrides } = await getSchedule(db, ctx);
  if (!isScheduled(from, versions, overrides)) throw new ScheduleError("The source day is not scheduled");
  if (isScheduled(to, versions, overrides)) throw new ScheduleError("That day is already scheduled");
  await write(db, { date: to, scheduled: true }, ctx);
  try {
    await write(db, { date: from, scheduled: false }, ctx);
  } catch {
    throw new PartialMoveError(`${to} was added, but ${from} could not be unscheduled. Both days are scheduled for now.`);
  }
}
