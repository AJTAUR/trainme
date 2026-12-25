import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { readJson, route } from "@/lib/http";
import { MAX_TEMPLATE_BYTES, createTemplate, listTemplates } from "@/lib/templates";

export const runtime = "nodejs";

export const GET = route(async () => NextResponse.json(await listTemplates(getDb())));

export const POST = route(async (req: Request) =>
  NextResponse.json(await createTemplate(getDb(), await readJson(req, MAX_TEMPLATE_BYTES)), { status: 201 }));
