import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { readJson, route } from "@/lib/http";
import { MAX_IMPORT_BYTES, importWorkouts, parseDryRun } from "@/lib/importWorkouts";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Creates or updates workouts by name; ?dryRun=1 (or dryRun: true in the body) only reports what would happen. */
export const POST = route(async (req: Request) => {
  const body = await readJson(req, MAX_IMPORT_BYTES);
  const dryRun = parseDryRun(new URL(req.url).searchParams, body);
  return NextResponse.json(await importWorkouts(getDb(), body, await ctxFor(req), dryRun));
});
