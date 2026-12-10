import { asc } from "drizzle-orm";
import type { Db } from "@/db/client";
import { scheduleOverrides, scheduleVersions, sessionExercises, sessionSets, sessions } from "@/db/schema";
import { getOwnerContext } from "@/lib/home/ownerContext";
import { getStreak } from "@/lib/home/sessionsApi";
import { getSettings } from "@/lib/settingsApi";
import { listTemplates } from "@/lib/templates";

/**
 * Everything the owner has logged or configured, as plain JSON. It is built from an
 * explicit allow-list of tables: users (password hash), login attempts and push
 * subscriptions are never read, so they cannot leak.
 */
export async function buildExport(db: Db, now: Date = new Date()) {
  const ctx = await getOwnerContext(db, null, now);
  const [templates, versions, overrides, sessionRows, exerciseRows, setRows, settings, streak] = await Promise.all([
    listTemplates(db),
    db.select().from(scheduleVersions).orderBy(asc(scheduleVersions.effectiveFrom)),
    db.select().from(scheduleOverrides).orderBy(asc(scheduleOverrides.date)),
    db.select().from(sessions).orderBy(asc(sessions.startedAt)),
    db.select().from(sessionExercises).orderBy(asc(sessionExercises.position)),
    db.select().from(sessionSets).orderBy(asc(sessionSets.setNumber)),
    getSettings(db),
    getStreak(db, ctx),
  ]);

  return {
    version: 1 as const,
    exportedAt: now.toISOString(),
    today: ctx.today,
    templates,
    sessions: sessionRows.map((s) => ({
      ...s,
      exercises: exerciseRows
        .filter((e) => e.sessionId === s.id)
        .map((e) => ({ ...e, sets: setRows.filter((x) => x.sessionExerciseId === e.id) })),
    })),
    scheduleVersions: versions,
    scheduleOverrides: overrides,
    settings,
    streak,
  };
}
