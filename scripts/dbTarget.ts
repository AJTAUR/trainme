/**
 * Which database a write script (seed:user, import:exercises) is about to change.
 *
 * Trap this guards: a terminal that ran the local dev setup still has
 * TRAINME_DB_DRIVER=pglite exported, so "seeding production" from it would
 * silently write the LOCAL PGlite folder instead of Neon. Such runs are refused
 * unless `--local` says that is intended. Otherwise the target host is printed
 * (host only: the user name and password in DATABASE_URL are never shown).
 */
export type DbTarget = { ok: true; label: string } | { ok: false; message: string };

export function dbTarget(env: Record<string, string | undefined>, argv: string[]): DbTarget {
  const local = argv.includes("--local");
  if (env.TRAINME_DB_DRIVER === "pglite") {
    if (local) return { ok: true, label: `LOCAL PGlite database in ${env.TRAINME_PGLITE_DIR ?? "(TRAINME_PGLITE_DIR not set)"}` };
    return {
      ok: false,
      message:
        "TRAINME_DB_DRIVER=pglite is set in this terminal, so this would write the LOCAL dev database, not Neon. " +
        "Open a fresh terminal (TRAINME_DB_DRIVER must not be set) to change the real database, " +
        "or add --local to write the local one on purpose.",
    };
  }
  if (local) {
    return { ok: false, message: "--local was given but TRAINME_DB_DRIVER=pglite is not set; refusing to write DATABASE_URL instead." };
  }
  const url = env.DATABASE_URL;
  if (!url) return { ok: false, message: "DATABASE_URL is not set (put it in .env.local; see docs/deploy.md section 7)." };
  let host: string;
  try { host = new URL(url).hostname; } catch { host = ""; }
  if (!host) return { ok: false, message: "DATABASE_URL is not a valid postgres:// URL (value not shown)." };
  return { ok: true, label: `database host ${host}` };
}

/** Prints the target or exits with the refusal. Call before any write. */
export function requireDbTarget(argv: string[] = process.argv.slice(2)): void {
  const t = dbTarget(process.env, argv);
  if (!t.ok) throw new Error(t.message);
  console.log(`Target: ${t.label}`);
}
