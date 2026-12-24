/**
 * Pure helpers that decide how getDb() connects. No driver is imported here, so this module is
 * safe to load anywhere (tests, scripts, build) without touching a database.
 */
export type DriverName = "pglite" | "neon-http" | "postgres-js";

export type DatabaseEnv = { DATABASE_URL?: string; POSTGRES_URL?: string };
export type DriverEnv = DatabaseEnv & { TRAINME_DB_DRIVER?: string };

/**
 * The one place that decides which variable holds the database address: DATABASE_URL, else
 * POSTGRES_URL (the pooled address Vercel's Supabase integration adds). The integration's direct
 * and Prisma variants are never used. Surrounding whitespace (phone paste) is dropped.
 */
export function getDatabaseUrl(env: DatabaseEnv = process.env as DatabaseEnv): string | undefined {
  return env.DATABASE_URL?.trim() || env.POSTGRES_URL?.trim() || undefined;
}

/** For messages; isStrongPassword is the rule. */
export const DB_PASSWORD_RULE = "16 or more characters (or 12 or more with lowercase, uppercase and a digit)";

/**
 * Strong enough to derive the session key from: whoever holds one session cookie can test guesses
 * offline, and a right guess is also the database password.
 */
function isStrongPassword(pw: string): boolean {
  return pw.length >= 16 || (pw.length >= 12 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[0-9]/.test(pw));
}

/**
 * User, percent-decoded password and host of the database address, for the session key and the
 * /setup proof. Null when there is no secret worth trusting: no or invalid address, a missing or
 * weak password, or anything still in [brackets] (Supabase's placeholder). Never logged or shown.
 */
export function databaseCredentials(env: DatabaseEnv): { username: string; password: string; host: string } | null {
  const url = getDatabaseUrl(env);
  if (!url) return null;
  try {
    const u = new URL(url);
    const password = decodeURIComponent(u.password);
    if (!u.hostname || !isStrongPassword(password.trim()) || /^\[.*\]$/.test(password.trim())) return null;
    return { username: decodeURIComponent(u.username), password, host: u.hostname.toLowerCase() };
  } catch {
    return null; // unparsable URL or broken percent-encoding
  }
}

/** Host of a postgres URL, or throws without echoing the value (it holds a password). */
export function urlHost(url: string | undefined): string {
  if (!url) throw new Error("DATABASE_URL is not set (and neither is POSTGRES_URL)");
  let host = "";
  try { host = new URL(url).hostname; } catch { /* reported below */ }
  if (!host) throw new Error("DATABASE_URL (or POSTGRES_URL) is not a valid postgres:// URL (value not shown).");
  return host;
}

/** What may be shown about the database (setup page, script output): the host, never credentials. */
export function describeTarget(url: string | undefined): { host: string } {
  return { host: urlHost(url) };
}

/**
 * - "pglite": only when TRAINME_DB_DRIVER=pglite (dev/e2e; refused in production by client.ts).
 * - "neon-http": a host ending in .neon.tech (Neon's HTTP driver, as before).
 * - "postgres-js": any other host (Supabase transaction pooler, local Postgres).
 */
export function chooseDriver(env: DriverEnv): DriverName {
  if (env.TRAINME_DB_DRIVER === "pglite") return "pglite";
  const host = urlHost(getDatabaseUrl(env));
  return host.endsWith(".neon.tech") ? "neon-http" : "postgres-js";
}

/**
 * Query params added by ORM connection strings (Prisma: Supabase's "ORM" tab) and by Vercel's
 * Supabase integration (`supa=base-pooler.x`); not Postgres settings.
 */
const NON_POSTGRES_PARAMS = ["pgbouncer", "connection_limit", "pool_timeout", "schema", "statement_cache_size", "supa"];

/**
 * postgres-js sends every unknown query param as a startup parameter, and the server rejects
 * unknown ones (e.g. `?pgbouncer=true`), which would fail every query. Drops those params;
 * everything else (credentials, sslmode) stays byte-for-byte. Throws without echoing the value.
 */
export function cleanPostgresUrl(url: string): string {
  urlHost(url);
  const u = new URL(url);
  if (!NON_POSTGRES_PARAMS.some((k) => u.searchParams.has(k))) return url;
  for (const k of NON_POSTGRES_PARAMS) u.searchParams.delete(k);
  return u.toString();
}

export type PostgresOptions = {
  prepare: false;
  max: 1;
  idle_timeout: number;
  connect_timeout: number;
  ssl?: "require";
  onnotice: () => void;
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * postgres-js options for a serverless function talking to Supabase's transaction pooler (port 6543):
 * the pooler cannot keep prepared statements between transactions (prepare: false), and each
 * function instance holds at most one connection. SSL is required unless the host is local.
 */
export function postgresOptions(url: string): PostgresOptions {
  const host = urlHost(url);
  // onnotice: postgres-js logs server NOTICEs (e.g. "schema already exists, skipping") by default.
  const opts: PostgresOptions = { prepare: false, max: 1, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} };
  if (!LOCAL_HOSTS.has(host)) opts.ssl = "require";
  return opts;
}
