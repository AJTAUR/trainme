import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { settings, users } from "@/db/schema";
import { getOwnerContext, isValidTimezone } from "@/lib/home/ownerContext";
import { RequestError, hasNul } from "@/lib/http";
import { isOutdatedSchema } from "@/lib/setup/errors";
import { convertTemplatesUnit } from "@/lib/templates";
import type { Unit } from "@/lib/units";

export type Settings = { units: Unit; timezone: string; restDefaultSec: number; autoRest: boolean; goal: string | null };
export class SettingsError extends RequestError {}

export const MAX_GOAL = 200;

const BASE_COLUMNS = {
  units: settings.units, timezone: settings.timezone, restDefaultSec: settings.restDefaultSec, autoRest: settings.autoRest,
};

/** The stored row; without its goal while the database has not been updated to have one. */
async function readRow(db: Db): Promise<Settings | undefined> {
  try {
    return (await db.select({ ...BASE_COLUMNS, goal: settings.goal }).from(settings).limit(1))[0];
  } catch (e) {
    if (!isOutdatedSchema(e)) throw e;
    const [row] = await db.select(BASE_COLUMNS).from(settings).limit(1);
    return row && { ...row, goal: null };
  }
}

/** Stored settings, or defaults (timezone decided by getOwnerContext, the single source of truth). */
export async function getSettings(db: Db, clientTz?: string | null): Promise<Settings> {
  const ctx = await getOwnerContext(db, clientTz);
  return (await readRow(db)) ?? { units: "lb", timezone: ctx.timezone, restDefaultSec: 60, autoRest: false, goal: null };
}

/** Trimmed goal text; null, blank or absent means none. */
export function parseGoal(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v !== "string" || v.trim().length > MAX_GOAL || hasNul(v)) throw new SettingsError(`goal must be text of at most ${MAX_GOAL} characters`);
  return v.trim() || null;
}

/** The one login's email, or null before setup. Only for authenticated routes (it is a hint for password managers). */
export async function getOwnerEmail(db: Db): Promise<string | null> {
  const [owner] = await db.select({ email: users.email }).from(users).limit(1);
  return owner?.email ?? null;
}

export function parseSettingsPatch(body: unknown): Partial<Settings> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new SettingsError("Invalid body");
  const b = body as Record<string, unknown>;
  const patch: Partial<Settings> = {};
  if ("units" in b) {
    if (b.units !== "lb" && b.units !== "kg") throw new SettingsError("units must be lb or kg");
    patch.units = b.units;
  }
  if ("timezone" in b) {
    if (!isValidTimezone(b.timezone)) throw new SettingsError("timezone must be a valid IANA time zone");
    patch.timezone = b.timezone;
  }
  if ("restDefaultSec" in b) {
    const r = b.restDefaultSec;
    if (typeof r !== "number" || !Number.isInteger(r) || r < 10 || r > 600) throw new SettingsError("restDefaultSec must be a whole number from 10 to 600");
    patch.restDefaultSec = r;
  }
  if ("autoRest" in b) {
    if (typeof b.autoRest !== "boolean") throw new SettingsError("autoRest must be true or false");
    patch.autoRest = b.autoRest;
  }
  if ("goal" in b) patch.goal = parseGoal(b.goal);
  if (Object.keys(patch).length === 0) throw new SettingsError("Nothing to update");
  return patch;
}

/** Applies a validated patch. Template weights convert only when `units` actually changes. */
export async function updateSettings(db: Db, patch: Partial<Settings>): Promise<{ settings: Settings; convertedTemplates: number }> {
  const current = await getSettings(db);
  const [owner] = await db.select({ id: users.id }).from(users).limit(1);
  if (!owner) throw new SettingsError("No owner account");
  if (!(await readRow(db))) await db.insert(settings).values({ userId: owner.id, ...current }).onConflictDoNothing();

  let convertedTemplates = 0;
  // Convert first: if it fails midway the stored unit is unchanged and a retry finishes the rest.
  if (patch.units && patch.units !== current.units) convertedTemplates = await convertTemplatesUnit(db, patch.units);
  await db.update(settings).set(patch).where(eq(settings.userId, owner.id));
  return { settings: await getSettings(db), convertedTemplates };
}
