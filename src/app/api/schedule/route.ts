import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { PartialMoveError, ScheduleError, getSchedule, moveWorkout, setAssignments, setOverride, setWeekdays } from "@/lib/home/scheduleApi";
import { readJson, route } from "@/lib/http";

export const runtime = "nodejs";

const MAX_BYTES = 16 * 1024;

export const GET = route(async (req: Request) => NextResponse.json(await getSchedule(getDb(), await ctxFor(req))));

/** Body: { assignments: { "0": templateId, ... }, weekdays?: number[] }: which workout each weekday has. */
export const PUT = route(async (req: Request) => {
  const body = await readJson(req, MAX_BYTES);
  if (!body || typeof body !== "object") throw new ScheduleError("Send assignments");
  const db = getDb();
  const ctx = await ctxFor(req);
  await setAssignments(db, body, ctx);
  return NextResponse.json(await getSchedule(db, ctx));
});

/** Body: { weekdays: number[] } | { override: { date, scheduled, templateId? } } | { move: { from, to } }. "Today" comes from the server. */
export const POST = route(async (req: Request) => {
  const body = (await readJson(req, MAX_BYTES)) as {
    weekdays?: unknown; override?: { date: unknown; scheduled: unknown; templateId?: unknown }; move?: { from: unknown; to: unknown };
  } | null;
  if (!body || typeof body !== "object" || [body.weekdays, body.override, body.move].filter((v) => v !== undefined).length !== 1) {
    throw new ScheduleError("Send exactly one of weekdays, override or move");
  }
  const db = getDb();
  const ctx = await ctxFor(req);
  try {
    if (body.weekdays !== undefined) await setWeekdays(db, body.weekdays, ctx);
    if (body.override !== undefined) {
      if (!body.override || typeof body.override !== "object") throw new ScheduleError("override must be an object");
      await setOverride(db, body.override, ctx);
    }
    if (body.move !== undefined) {
      if (!body.move || typeof body.move !== "object") throw new ScheduleError("move must be an object");
      await moveWorkout(db, body.move, ctx);
    }
  } catch (e) {
    if (e instanceof PartialMoveError) return NextResponse.json({ error: e.message, partial: true }, { status: 500 });
    throw e;
  }
  return NextResponse.json(await getSchedule(db, ctx));
});
