import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { SettingsError, getOwnerEmail, getSettings, parseSettingsPatch, updateSettings } from "@/lib/settingsApi";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const tz = new URL(req.url).searchParams.get("tz");
  const db = getDb();
  // ownerEmail: this route is behind the session middleware (it is not in the public allowlist).
  return NextResponse.json({ ...(await getSettings(db, tz)), ownerEmail: await getOwnerEmail(db) });
}

export async function PUT(req: Request) {
  try {
    const body = await req.json().catch(() => { throw new SettingsError("Invalid JSON"); });
    return NextResponse.json(await updateSettings(getDb(), parseSettingsPatch(body)));
  } catch (e) {
    if (e instanceof SettingsError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
