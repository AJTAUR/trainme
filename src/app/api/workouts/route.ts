import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import type { TemplateKind } from "@/db/schema";
import { listWorkouts } from "@/lib/home/workoutsApi";
import { RequestError, route } from "@/lib/http";
import { TEMPLATE_KINDS } from "@/lib/templates";

export const runtime = "nodejs";

/** Workout cards, optionally only ?kind=main|extra|backup. */
export const GET = route(async (req: Request) => {
  const kind = new URL(req.url).searchParams.get("kind");
  if (kind !== null && !TEMPLATE_KINDS.includes(kind as TemplateKind)) throw new RequestError("kind must be main, extra or backup");
  return NextResponse.json(await listWorkouts(getDb(), (kind as TemplateKind | null) ?? undefined));
});
