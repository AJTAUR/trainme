import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { listSessions } from "@/lib/home/sessionsApi";

export const runtime = "nodejs";

const int = (v: string | null, d: number, min: number, max: number) => {
  const n = v === null ? d : Number(v);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : d;
};

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return NextResponse.json(await listSessions(getDb(), { limit: int(q.get("limit"), 30, 1, 200), offset: int(q.get("offset"), 0, 0, 100000) }));
}
