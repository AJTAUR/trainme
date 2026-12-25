import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { readJson, route } from "@/lib/http";
import { MAX_IMPORT_BYTES, importWorkouts } from "@/lib/importWorkouts";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Creates or updates workouts by name; ?dryRun=1 only reports what would happen. */
export const POST = route(async (req: Request) => {
  const dryRun = new URL(req.url).searchParams.get("dryRun") === "1";
  const body = await readJson(req, MAX_IMPORT_BYTES);
  return NextResponse.json(await importWorkouts(getDb(), body, await ctxFor(req), dryRun));
});
