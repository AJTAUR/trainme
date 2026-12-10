import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { PartialMoveError, ScheduleError, getSchedule, moveWorkout, setOverride, setWeekdays } from "@/lib/home/scheduleApi";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return NextResponse.json(await getSchedule(getDb(), await ctxFor(req)));
}

/** Body: { weekdays?: number[]; override?: { date, scheduled } }. "Today" comes from the server. */
export async function POST(req: Request) {
  let body: { weekdays?: unknown; override?: { date: unknown; scheduled: unknown }; move?: { from: unknown; to: unknown } } | null;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object" || [body.weekdays, body.override, body.move].filter((v) => v !== undefined).length !== 1) {
    return NextResponse.json({ error: "Send exactly one of weekdays, override or move" }, { status: 400 });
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
    if (e instanceof ScheduleError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  return NextResponse.json(await getSchedule(db, ctx));
}
