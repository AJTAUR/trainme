import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { ScheduleError, getSchedule, setOverride, setWeekdays } from "@/lib/home/scheduleApi";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return NextResponse.json(await getSchedule(getDb(), await ctxFor(req)));
}

/** Body: { weekdays?: number[]; override?: { date, scheduled } }. "Today" comes from the server. */
export async function POST(req: Request) {
  let body: { weekdays?: unknown; override?: { date?: unknown; scheduled?: unknown } } | null;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  if (!body || typeof body !== "object" || (body.weekdays === undefined && body.override === undefined)) {
    return NextResponse.json({ error: "weekdays or override is required" }, { status: 400 });
  }
  const db = getDb();
  const ctx = await ctxFor(req);
  try {
    if (body.weekdays !== undefined) await setWeekdays(db, body.weekdays, ctx);
    if (body.override !== undefined) {
      if (!body.override || typeof body.override !== "object") throw new ScheduleError("override must be an object");
      await setOverride(db, body.override, ctx);
    }
  } catch (e) {
    if (e instanceof ScheduleError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  return NextResponse.json(await getSchedule(db, ctx));
}
