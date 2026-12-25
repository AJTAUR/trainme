import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { ctxFor } from "@/lib/home/routeCtx";
import { RequestError, readJson, route } from "@/lib/http";
import { MAX_TEMPLATE_BYTES, deleteTemplate, getTemplate, updateTemplate } from "@/lib/templates";
import { isUuid } from "@/lib/uuid";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

async function idFrom({ params }: Ctx): Promise<string> {
  const { id } = await params;
  if (!isUuid(id)) throw new RequestError("Invalid id");
  return id;
}
const orNotFound = (body: unknown) => {
  if (!body) throw new RequestError("Template not found", 404);
  return NextResponse.json(body);
};

export const GET = route(async (_req: Request, ctx: Ctx) => orNotFound(await getTemplate(getDb(), await idFrom(ctx))));

export const PUT = route(async (req: Request, ctx: Ctx) => {
  const id = await idFrom(ctx);
  return orNotFound(await updateTemplate(getDb(), id, await readJson(req, MAX_TEMPLATE_BYTES)));
});

export const DELETE = route(async (req: Request, ctx: Ctx) => {
  const id = await idFrom(ctx);
  const { today } = await ctxFor(req);
  const result = await deleteTemplate(getDb(), id, today);
  return orNotFound(result && { ok: true, ...result });
});
