import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { searchExercises } from "@/lib/exerciseSearch";

export const runtime = "nodejs";

const int = (v: string | null) => (v !== null && /^\d+$/.test(v) ? Number(v) : undefined);

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const result = await searchExercises(getDb(), {
    q: p.get("q") ?? undefined,
    muscle: p.get("muscle") || undefined,
    equipment: p.get("equipment") || undefined,
    limit: int(p.get("limit")),
    offset: int(p.get("offset")),
  });
  return NextResponse.json(result);
}
