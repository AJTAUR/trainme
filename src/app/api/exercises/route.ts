import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { MAX_LIMIT, searchExercises } from "@/lib/exerciseSearch";

export const runtime = "nodejs";

const int = (v: string | null) => (v !== null && /^\d+$/.test(v) ? Number(v) : undefined);

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const result = await searchExercises(getDb(), {
    q: p.get("q") ?? undefined,
    muscle: p.get("muscle") || undefined,
    equipment: p.get("equipment") || undefined,
    ids: p.has("ids") ? p.get("ids")!.split(",").filter(Boolean).slice(0, MAX_LIMIT) : undefined,
    limit: int(p.get("limit")),
    offset: int(p.get("offset")),
  });
  return NextResponse.json(result);
}
