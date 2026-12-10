import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { lastSets } from "@/lib/workout/lastSets";

export const runtime = "nodejs";

/** GET /api/history/last-sets?exerciseId=<id> -> LastSet[] from the latest completed session with it. */
export async function GET(req: Request) {
  const exerciseId = new URL(req.url).searchParams.get("exerciseId")?.trim();
  if (!exerciseId || exerciseId.length > 200) {
    return NextResponse.json({ error: "exerciseId is required" }, { status: 400 });
  }
  return NextResponse.json(await lastSets(getDb(), exerciseId));
}
