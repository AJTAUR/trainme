import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { getStreak } from "@/lib/home/sessionsApi";

export const runtime = "nodejs";

export async function GET(req: Request) {
  return NextResponse.json(await getStreak(getDb(), await ctxFor(req)));
}
