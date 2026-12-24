/**
 * Which database a write script (seed:user, import:exercises) is about to change.
 *
 * Trap this guards: a terminal that ran the local dev setup still has
 * TRAINME_DB_DRIVER=pglite exported, so "seeding production" from it would
 * silently write the LOCAL PGlite folder instead of the real database. Such runs are refused
 * unless `--local` says that is intended. Otherwise the target host is printed
 * (host only: the user name and password in the address are never shown) with the driver getDb() will use.
 */
import { chooseDriver, describeTarget, getDatabaseUrl, type DriverName } from "../src/db/driver";

export type DbTarget = { ok: true; label: string } | { ok: false; message: string };

export function dbTarget(env: Record<string, string | undefined>, argv: string[]): DbTarget {
  const local = argv.includes("--local");
  if (env.TRAINME_DB_DRIVER === "pglite") {
    if (local) return { ok: true, label: `LOCAL PGlite database in ${env.TRAINME_PGLITE_DIR ?? "(TRAINME_PGLITE_DIR not set)"}` };
    return {
      ok: false,
      message:
        "TRAINME_DB_DRIVER=pglite is set in this terminal, so this would write the LOCAL dev database, not the real one (Supabase/Neon). " +
        "Open a fresh terminal (TRAINME_DB_DRIVER must not be set) to change the real database, " +
        "or add --local to write the local one on purpose.",
    };
  }
  if (local) {
    return { ok: false, message: "--local was given but TRAINME_DB_DRIVER=pglite is not set; refusing to write the DATABASE_URL / POSTGRES_URL database instead." };
  }
  const url = getDatabaseUrl(env);
  if (!url) return { ok: false, message: "DATABASE_URL is not set, and neither is POSTGRES_URL (put one in .env.local; see docs/deploy.md, Alternative: from a computer)." };
  let host: string;
  let driver: DriverName;
  try {
    host = describeTarget(url).host;
    driver = chooseDriver({ TRAINME_DB_DRIVER: env.TRAINME_DB_DRIVER, DATABASE_URL: url });
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  return { ok: true, label: `database host ${host} (driver: ${driver})` };
}

/** Prints the target or exits with the refusal. Call before any write. */
export function requireDbTarget(argv: string[] = process.argv.slice(2)): void {
  const t = dbTarget(process.env, argv);
  if (!t.ok) throw new Error(t.message);
  console.log(`Target: ${t.label}`);
}
