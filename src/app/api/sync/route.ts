import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { applySync } from "@/lib/sync/applySync";
import { SyncValidationError, parseSyncBatch } from "@/lib/sync/validate";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  try {
    await applySync(getDb(), parseSyncBatch(body), new Date());
    return new Response(null, { status: 204 });
  } catch (e) {
    if (e instanceof SyncValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
