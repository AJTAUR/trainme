import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { readJson, route } from "@/lib/http";
import { getOwnerEmail, getSettings, parseSettingsPatch, updateSettings } from "@/lib/settingsApi";

export const runtime = "nodejs";

export const GET = route(async (req: Request) => {
  const tz = new URL(req.url).searchParams.get("tz");
  const db = getDb();
  // ownerEmail: this route is behind the session middleware (it is not in the public allowlist).
  return NextResponse.json({ ...(await getSettings(db, tz)), ownerEmail: await getOwnerEmail(db) });
});

export const PUT = route(async (req: Request) =>
  NextResponse.json(await updateSettings(getDb(), parseSettingsPatch(await readJson(req, 16 * 1024)))));
