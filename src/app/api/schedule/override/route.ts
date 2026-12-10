import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { ScheduleError, getSchedule, removeOverride } from "@/lib/home/scheduleApi";

export const runtime = "nodejs";

/** DELETE /api/schedule/override?date=YYYY-MM-DD removes a today-or-future override. */
export async function DELETE(req: Request) {
  const db = getDb();
  const ctx = await ctxFor(req);
  try {
    await removeOverride(db, new URL(req.url).searchParams.get("date"), ctx);
  } catch (e) {
    if (e instanceof ScheduleError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  return NextResponse.json(await getSchedule(db, ctx));
}
