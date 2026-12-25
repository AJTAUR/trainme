import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { upcomingWorkouts } from "@/lib/home/workoutsApi";
import { RequestError, route } from "@/lib/http";

export const runtime = "nodejs";

/** Planned workouts by date, today first: ?days=1..60 (default 14). */
export const GET = route(async (req: Request) => {
  const days = Number(new URL(req.url).searchParams.get("days") ?? 14);
  if (!Number.isInteger(days) || days < 1 || days > 60) throw new RequestError("days must be a whole number from 1 to 60");
  return NextResponse.json(await upcomingWorkouts(getDb(), await ctxFor(req), days));
});
