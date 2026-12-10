import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { deleteSession, getSessionDetail } from "@/lib/home/sessionsApi";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const d = await getSessionDetail(getDb(), (await params).id);
  return d ? NextResponse.json(d) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  return (await deleteSession(getDb(), (await params).id))
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Not found" }, { status: 404 });
}
