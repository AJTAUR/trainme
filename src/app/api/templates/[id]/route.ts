import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { TemplateValidationError, deleteTemplate, updateTemplate } from "@/lib/templates";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const badId = () => NextResponse.json({ error: "Invalid id" }, { status: 400 });
const notFound = () => NextResponse.json({ error: "Template not found" }, { status: 404 });

export async function PUT(req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!UUID.test(id)) return badId();
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  try {
    const t = await updateTemplate(getDb(), id, body);
    return t ? NextResponse.json(t) : notFound();
  } catch (e) {
    if (e instanceof TemplateValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  if (!UUID.test(id)) return badId();
  return (await deleteTemplate(getDb(), id)) ? NextResponse.json({ ok: true }) : notFound();
}
