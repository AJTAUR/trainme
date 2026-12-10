import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { getMonthCalendar } from "@/lib/home/sessionsApi";

export const runtime = "nodejs";

/** GET /api/sessions/calendar?month=YYYY-MM -> { completed: string[], abandoned: string[] } (local dates). */
export async function GET(req: Request) {
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "month must be YYYY-MM" }, { status: 400 });
  return NextResponse.json(await getMonthCalendar(getDb(), month));
}
