import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { getSchedule, removeOverride } from "@/lib/home/scheduleApi";
import { route } from "@/lib/http";

export const runtime = "nodejs";

/** DELETE /api/schedule/override?date=YYYY-MM-DD removes a today-or-future override. */
export const DELETE = route(async (req: Request) => {
  const db = getDb();
  const ctx = await ctxFor(req);
  await removeOverride(db, new URL(req.url).searchParams.get("date"), ctx);
  return NextResponse.json(await getSchedule(db, ctx));
});
