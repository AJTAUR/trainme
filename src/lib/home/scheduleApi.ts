import { eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";
import { scheduleOverrides, scheduleVersions, workoutTemplates, type WeekdayAssignments } from "@/db/schema";
import { isScheduled, plannedOn, validateScheduleChange, versionOn, type Override, type ScheduleVersion } from "@/lib/schedule";
import { RequestError } from "@/lib/http";
import { isUuid } from "@/lib/uuid";
import type { OwnerContext } from "./ownerContext";

export class ScheduleError extends RequestError {}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkDate(date: unknown): asserts date is string {
  const parsed = typeof date === "string" && DATE_RE.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  // An impossible month makes an invalid Date (toISOString would throw); February 30 rolls over to March.
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new ScheduleError("date must be a valid YYYY-MM-DD");
  }
}

function checkNotPast(date: string, ctx: OwnerContext) {
  const v = validateScheduleChange({ date }, ctx.today);
  if (!v.ok) throw new ScheduleError(v.reason ?? "Invalid date");
}

/** `assignments` are the current version's. A version or override mentions workouts only when it has any. */
export async function getSchedule(db: Db, ctx: OwnerContext) {
  const versions: ScheduleVersion[] = (await db.select().from(scheduleVersions).orderBy(scheduleVersions.effectiveFrom))
    .map((v) => ({
      effectiveFrom: v.effectiveFrom, weekdays: v.weekdays, ...(Object.keys(v.assignments).length > 0 && { assignments: v.assignments }),
    }));
  const overrides: Override[] = (await db.select().from(scheduleOverrides).orderBy(scheduleOverrides.date))
    .map((o) => ({ date: o.date, scheduled: o.scheduled, ...(o.templateId !== null && { templateId: o.templateId }) }));
  const assignments: WeekdayAssignments = versionOn(ctx.today, versions)?.assignments ?? {};
  return { versions, overrides, assignments, today: ctx.today, timezone: ctx.timezone };
}

function parseWeekdays(weekdays: unknown): number[] {
  if (
    !Array.isArray(weekdays) || weekdays.length === 0 ||
    !weekdays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) ||
    new Set(weekdays).size !== weekdays.length
  ) {
    throw new ScheduleError("weekdays must be a non-empty list of distinct days 0-6");
  }
  return [...(weekdays as number[])].sort((a, b) => a - b);
}

export const currentVersion = async (db: Db, ctx: OwnerContext) => versionOn(ctx.today, await db.select().from(scheduleVersions));

const onlyDays = (assignments: WeekdayAssignments, days: number[]): WeekdayAssignments =>
  Object.fromEntries(Object.entries(assignments).filter(([day]) => days.includes(Number(day))));

/** Writes the version that starts today. Earlier versions are never touched, so the past keeps its plan. */
async function writeTodaysVersion(db: Db, current: { id: string; effectiveFrom: string } | undefined, values: { weekdays: number[]; assignments: WeekdayAssignments }, ctx: OwnerContext) {
  if (current?.effectiveFrom === ctx.today) await db.update(scheduleVersions).set(values).where(eq(scheduleVersions.id, current.id));
  else await db.insert(scheduleVersions).values({ effectiveFrom: ctx.today, ...values });
}

/** Changes the workout days from today on. Days that stay keep their assigned workout. */
export async function setWeekdays(db: Db, weekdays: unknown, ctx: OwnerContext): Promise<void> {
  const days = parseWeekdays(weekdays);
  const current = await currentVersion(db, ctx);
  await writeTodaysVersion(db, current, { weekdays: days, assignments: onlyDays(current?.assignments ?? {}, days) }, ctx);
}

async function assertTemplatesExist(db: Db, ids: string[]) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return;
  const found = await db.select({ id: workoutTemplates.id }).from(workoutTemplates).where(inArray(workoutTemplates.id, wanted));
  if (found.length !== wanted.length) throw new ScheduleError("That workout no longer exists");
}

/**
 * Replaces which workout each weekday has. Assigned days become workout days; `weekdays`, when
 * given, is the exact list of workout days instead. Choosing workouts for the same days updates the
 * current version; other days start a new version today, so past days (and the streak) never change.
 */
export async function setAssignments(db: Db, body: { weekdays?: unknown; assignments?: unknown }, ctx: OwnerContext): Promise<void> {
  const raw = body.assignments;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new ScheduleError("assignments must be an object of weekday (0-6) to workout id");
  const assignments: WeekdayAssignments = {};
  for (const [day, id] of Object.entries(raw)) {
    if (!/^[0-6]$/.test(day)) throw new ScheduleError("Weekdays go from 0 (Sunday) to 6 (Saturday)");
    if (!isUuid(id)) throw new ScheduleError("Each assigned workout must be a workout id");
    assignments[day] = id.toLowerCase();
  }
  const assigned = Object.keys(assignments).map(Number);
  const current = await currentVersion(db, ctx);
  const days = parseWeekdays(body.weekdays ?? [...new Set([...(current?.weekdays ?? []), ...assigned])]);
  if (assigned.some((d) => !days.includes(d))) throw new ScheduleError("Every assigned day must be one of the weekdays");
  await assertTemplatesExist(db, Object.values(assignments));

  const sameDays = current && [...current.weekdays].sort().join() === days.join();
  if (sameDays) await db.update(scheduleVersions).set({ assignments }).where(eq(scheduleVersions.id, current.id));
  else await writeTodaysVersion(db, current, { weekdays: days, assignments }, ctx);
}

/** `templateId`: the workout for that date; without it the date has whatever its weekday has. */
export async function setOverride(db: Db, o: { date: unknown; scheduled: unknown; templateId?: unknown }, ctx: OwnerContext): Promise<void> {
  checkDate(o.date);
  if (typeof o.scheduled !== "boolean") throw new ScheduleError("scheduled must be a boolean");
  checkNotPast(o.date, ctx);
  let templateId: string | null = null;
  if (o.templateId != null) {
    if (!isUuid(o.templateId)) throw new ScheduleError("templateId must be a workout id");
    templateId = o.templateId.toLowerCase();
    await assertTemplatesExist(db, [templateId]);
  }
  await db.insert(scheduleOverrides).values({ date: o.date, scheduled: o.scheduled, templateId })
    .onConflictDoUpdate({ target: scheduleOverrides.date, set: { scheduled: o.scheduled, templateId } });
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
  const planned = plannedOn(from, versions, overrides);
  if (!planned.scheduled) throw new ScheduleError("The source day is not scheduled");
  if (isScheduled(to, versions, overrides)) throw new ScheduleError("That day is already scheduled");
  await write(db, { date: to, scheduled: true, ...(planned.templateId && { templateId: planned.templateId }) }, ctx);
  try {
    await write(db, { date: from, scheduled: false }, ctx);
  } catch {
    throw new PartialMoveError(`${to} was added, but ${from} could not be unscheduled. Both days are scheduled for now.`);
  }
}
