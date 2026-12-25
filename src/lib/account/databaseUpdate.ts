import type { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";
import { errorLabel } from "@/lib/setup/errors";
import { pendingMigrations } from "@/lib/setup/status";

/**
 * Applies pending migrations from inside the app, so a release that changes the database needs no
 * database password: the signed-in owner taps "Update now". Same migrator and same record of
 * applied migrations as /setup (src/lib/setup/deps.ts).
 */
export type DatabaseUpdateDeps = {
  getDb: () => Db;
  /** Applies the migrations in migrationsFolder (idempotent). */
  migrate: (db: Db) => Promise<void>;
  migrationsFolder: string;
};
export type DatabaseStatus = { upToDate: boolean; pending: string[] };

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export function createDatabaseUpdateHandlers(deps: DatabaseUpdateDeps) {
  /** The database, for the signed-in owner only. Middleware already asks for a session; this does not rely on it. */
  async function authorize(req: NextRequest): Promise<Db | Response> {
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    const session = token ? await verifySessionToken(token) : null;
    if (!session) return json({ error: "Unauthorized" }, 401);
    const db = deps.getDb();
    const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.id, session.userId)).limit(1);
    return owner ? db : json({ error: "Only the owner can do this." }, 403);
  }

  function handler(name: string, failure: string, run: (db: Db) => Promise<Response>) {
    return async (req: NextRequest): Promise<Response> => {
      try {
        const db = await authorize(req);
        return db instanceof Response ? db : await run(db);
      } catch (e) {
        console.error(`database ${name} failed: ${errorLabel(e)}`); // a code only: messages can hold connection details
        return json({ error: failure }, 502);
      }
    };
  }

  const pending = (db: Db) => pendingMigrations(db, deps.migrationsFolder);

  return {
    /** GET -> { upToDate, pending: migration names } */
    status: handler("update check", "Could not check for updates. Try again in a minute.", async (db) => {
      const names = await pending(db);
      return json({ upToDate: names.length === 0, pending: names } satisfies DatabaseStatus);
    }),

    /** POST -> { upToDate: true, applied: migration names }; nothing pending is fine. */
    run: handler("update", "Could not update the database. Your data is unchanged. Try again in a minute.", async (db) => {
      const names = await pending(db);
      if (!names.length) return json({ upToDate: true, applied: [] });
      try {
        await deps.migrate(db);
      } catch (e) {
        // Another tap (or /setup) may have applied the same migrations at the same moment.
        if ((await pending(db)).length) throw e;
        return json({ upToDate: true, applied: [] });
      }
      return json({ upToDate: true, applied: names });
    }),
  };
}
