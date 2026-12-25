import type { Db } from "@/db/client";
import { settings, users } from "@/db/schema";
import { localDate } from "@/lib/schedule";
import { isOutdatedSchema } from "@/lib/setup/errors";

export type OwnerContext = { timezone: string; today: string };

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 100) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * The one place the owner's timezone and "today" are decided, always from the
 * server. `settings.timezone` wins when a settings row exists. Only when none
 * exists is a (valid) client IANA zone accepted, and it is then persisted so
 * later requests no longer depend on the client. Otherwise UTC.
 */
export async function getOwnerContext(db: Db, clientTz?: string | null, now: Date = new Date()): Promise<OwnerContext> {
  const [row] = await db.select({ timezone: settings.timezone }).from(settings).limit(1);
  let timezone = row?.timezone ?? "UTC";
  if (!row && isValidTimezone(clientTz)) {
    timezone = clientTz;
    const [owner] = await db.select({ id: users.id }).from(users).limit(1);
    if (owner) {
      try {
        await db.insert(settings).values({ userId: owner.id, timezone }).onConflictDoNothing();
      } catch (e) {
        if (!isOutdatedSchema(e)) throw e; // stored on a later request, once the database is updated
      }
    }
  }
  return { timezone, today: localDate(now.toISOString(), timezone) };
}
