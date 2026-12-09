import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { TemplateValidationError, createTemplate, listTemplates } from "@/lib/templates";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json(await listTemplates(getDb()));
}

export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  try {
    return NextResponse.json(await createTemplate(getDb(), body), { status: 201 });
  } catch (e) {
    if (e instanceof TemplateValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
