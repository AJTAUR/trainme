/**
 * Turns a database/driver error into plain words for the setup page. Never returns the raw
 * message (it could contain parts of the connection string), only fixed texts chosen by code.
 */
const POOLER_HINT =
  "Could not reach the database. Check that DATABASE_URL (or POSTGRES_URL) in Vercel is the Supabase Transaction pooler address (port 6543, host ending in pooler.supabase.com), then redeploy.";

function codesOf(err: unknown): string[] {
  const codes: string[] = [];
  let e: unknown = err;
  for (let i = 0; i < 5 && e && typeof e === "object"; i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") codes.push(code);
    e = (e as { cause?: unknown }).cause;
  }
  return codes;
}

export function describeDbError(err: unknown): string {
  const codes = codesOf(err);
  if (codes.includes("28P01") || codes.includes("28000")) {
    return "The database rejected the password in DATABASE_URL (or POSTGRES_URL). Copy the Transaction pooler address again, put your database password in it (reset it under Project Settings, Database if needed), save it in Vercel and redeploy.";
  }
  if (codes.includes("ENOTFOUND") || codes.includes("EAI_AGAIN")) {
    return "The database host in DATABASE_URL (or POSTGRES_URL) was not found. Check it is the Supabase Transaction pooler address (host ending in pooler.supabase.com).";
  }
  if (codes.includes("3D000")) return "The database name in DATABASE_URL (or POSTGRES_URL) does not exist. Use the address exactly as Supabase shows it.";
  const message = err instanceof Error ? err.message : "";
  // Our own configuration errors are safe to show (they never contain the URL).
  if (/^DATABASE_URL is not set/.test(message) || /^DATABASE_URL (\(or POSTGRES_URL\) )?is not a valid postgres/.test(message)) {
    return `${message.replace(/\.$/, "")}. Add DATABASE_URL (the Supabase Transaction pooler address) in Vercel and redeploy.`;
  }
  return POOLER_HINT;
}

/** Postgres "relation does not exist": the tables have not been created yet. */
export function isMissingTable(err: unknown): boolean {
  return codesOf(err).includes("42P01");
}

/** Postgres unique violation (23505), e.g. the single-owner index rejecting a second login. */
export function isUniqueViolation(err: unknown): boolean {
  return codesOf(err).includes("23505");
}

/** Short, safe label for server logs (an error code, never a message). */
export function errorLabel(err: unknown): string {
  return codesOf(err)[0] ?? (err instanceof Error ? err.name : "unknown");
}

/**
 * A column or table this version needs does not exist: new code is running on a database that has
 * not had its latest migration yet (undefined_column, undefined_table).
 */
export function isOutdatedSchema(err: unknown): boolean {
  const codes = codesOf(err);
  return codes.includes("42703") || codes.includes("42P01");
}
