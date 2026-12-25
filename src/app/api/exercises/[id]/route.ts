import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { getExerciseDetail } from "@/lib/exerciseDetail";
import { RequestError, route } from "@/lib/http";

export const runtime = "nodejs";

export const GET = route(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  if (!id || id.length > 200) throw new RequestError("Invalid id");
  const detail = await getExerciseDetail(getDb(), id);
  if (!detail) throw new RequestError("Exercise not found", 404);
  return NextResponse.json(detail);
});
