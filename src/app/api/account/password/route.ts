import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { changePassword } from "@/lib/account/changePassword";
import { SESSION_COOKIE, createSessionToken, sessionCookieOptions, verifySessionToken } from "@/lib/auth";
import { errorLabel } from "@/lib/setup/errors";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    // Middleware already requires a session; the user id must come from the verified cookie.
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    const session = token ? await verifySessionToken(token) : null;
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    let body: unknown;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

    const result = await changePassword(getDb(), session.userId, body, new Date());
    const res = NextResponse.json(result.body, { status: result.status });
    // Renewed so this device stays signed in for another 30 days (other devices: see changePassword).
    if (result.status === 200) res.cookies.set(SESSION_COOKIE, await createSessionToken(session.userId), sessionCookieOptions());
    return res;
  } catch (e) {
    // A code only: database error messages can contain query parameters (the new hash).
    console.error(`change password failed: ${errorLabel(e)}`);
    return NextResponse.json({ error: "Could not change the password. Try again in a minute." }, { status: 500 });
  }
}
