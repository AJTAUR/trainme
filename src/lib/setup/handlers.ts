/**
 * The one-time /setup flow (phone-only deploy: no terminal for db:migrate, seed:user or
 * import:exercises). Every handler is guarded by a proof in the x-setup-token header, the database
 * password or the optional SETUP_TOKEN (./token.ts):
 * - no usable proof configured: setup is off (status {disabled:true}, stages 503).
 * - wrong or missing proof: waits ~600 ms, then 401, with no side effects except the counter below.
 * - POST /api/setup/reset-password: phone-only "forgot password" (owner must exist), same guard.
 * - once a login exists: 5 wrong proofs within 15 minutes lock every setup call (429) until they age out.
 * Route files under src/app/api/setup only wire these to real dependencies (./deps.ts).
 */
import type { Db } from "@/db/client";
import type { DriverName } from "@/db/driver";
import { describeTarget, getDatabaseUrl } from "@/db/driver";
import { users } from "@/db/schema";
import { checkLoginAllowed, recordFailedLogin } from "@/lib/auth";
import { fetchExercises, importExercises, type FetchLike } from "@/lib/exerciseImport";
import { resolveSessionKey, type SessionEnv } from "@/lib/session";
import { describeDbError, errorLabel, isMissingTable, isUniqueViolation } from "./errors";
import { DB_NOT_CONFIGURED, SIGN_IN_NOT_CONFIGURED } from "./messages";
import { ALREADY_COMPLETE, createOwner } from "./owner";
import { resetOwnerPassword } from "./reset";
import { getSetupProgress } from "./status";
import { SETUP_TOKEN_HEADER, WRONG_PROOF_DELAY_MS, checkSetupProof, configuredSetupToken, setupProofs } from "./token";

export type SetupEnv = SessionEnv & { SETUP_TOKEN?: string; OWNER_EMAIL?: string };

export type SetupDeps = {
  getDb: () => Db;
  env: SetupEnv;
  /** The driver getDb() uses (picks the matching migrator and how the target is described). */
  driver: () => DriverName;
  /** Applies the drizzle migrations in migrationsFolder to db (idempotent). */
  migrate: (db: Db) => Promise<void>;
  fetch: FetchLike;
  sleep: (ms: number) => Promise<void>;
  now: () => Date;
  lockSha: () => string;
  migrationsFolder: string;
};

const NO_STORE = { "cache-control": "no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

const DISABLED = `Setup is turned off. ${DB_NOT_CONFIGURED}`;
const WRONG_PROOF = "That isn't right. Use your Supabase database password.";
const LOCKED = "Too many wrong passwords. Wait 15 minutes, then try again.";

/** One counter for everyone: setup has a single secret, so guesses from any address add up. */
const SETUP_ATTEMPTS_KEY = "setup:global";

/**
 * The database for counting wrong proofs, or null while they are not counted: no login yet, tables
 * missing, or the database unreachable (then only the delay applies and setup stays usable).
 */
async function attemptsDb(deps: SetupDeps): Promise<{ db: Db; allowed: boolean } | null> {
  try {
    const db = deps.getDb();
    const [owner] = await db.select({ id: users.id }).from(users).limit(1);
    if (!owner) return null;
    return { db, allowed: await checkLoginAllowed(db, SETUP_ATTEMPTS_KEY, deps.now()) };
  } catch {
    return null;
  }
}

async function signInReady(env: SetupEnv): Promise<boolean> {
  return resolveSessionKey(env).then(() => true, () => false);
}

/** null = allowed; otherwise the response to send. */
async function guard(req: Request, deps: SetupDeps, kind: "status" | "stage"): Promise<Response | null> {
  const proofs = setupProofs(deps.env);
  if (!proofs) return kind === "status" ? json({ disabled: true }) : json({ error: DISABLED, disabled: true }, 503);
  const attempts = await attemptsDb(deps);
  // Checked before the proof: a right guess must not be recognisable while locked.
  if (attempts && !attempts.allowed) return json({ error: LOCKED }, 429);
  if (!checkSetupProof(req.headers.get(SETUP_TOKEN_HEADER), proofs)) {
    if (attempts) await recordFailedLogin(attempts.db, SETUP_ATTEMPTS_KEY, deps.now()).catch(() => {});
    await deps.sleep(WRONG_PROOF_DELAY_MS);
    return json({ error: WRONG_PROOF }, 401);
  }
  return null;
}

function dbFailure(stage: string, err: unknown): Response {
  // Log a code only: driver messages can echo parts of the connection string.
  console.error(`setup ${stage} failed: ${errorLabel(err)}`);
  return json({ error: describeDbError(err) }, 502);
}

function target(deps: SetupDeps): { host: string } {
  if (deps.driver() === "pglite") return { host: "local development database (PGlite)" };
  return describeTarget(getDatabaseUrl(deps.env));
}

export function createSetupHandlers(deps: SetupDeps) {
  return {
    async status(req: Request): Promise<Response> {
      const denied = await guard(req, deps, "status");
      if (denied) return denied;
      try {
        const db = deps.getDb();
        const progress = await getSetupProgress(db, deps.migrationsFolder);
        const hint = deps.env.OWNER_EMAIL?.trim().toLowerCase() || null;
        const tokenConfigured = configuredSetupToken(deps.env) !== null;
        return json({
          ...progress, ownerEmailHint: hint, tokenConfigured, signInReady: await signInReady(deps.env), target: target(deps),
        });
      } catch (e) {
        return dbFailure("status", e);
      }
    },

    async migrate(req: Request): Promise<Response> {
      const denied = await guard(req, deps, "stage");
      if (denied) return denied;
      try {
        const db = deps.getDb();
        await deps.migrate(db);
        return json({ ok: true, migrated: true });
      } catch (e) {
        return dbFailure("migrate", e);
      }
    },

    async exercises(req: Request): Promise<Response> {
      const denied = await guard(req, deps, "stage");
      if (denied) return denied;
      let db: Db;
      try {
        db = deps.getDb();
        const progress = await getSetupProgress(db, deps.migrationsFolder);
        if (!progress.migrated) return json({ error: "Create tables first (step 2), then load the exercises." }, 409);
      } catch (e) {
        return dbFailure("exercises", e);
      }
      const sha = deps.lockSha();
      let list;
      try {
        list = await fetchExercises(sha, deps.fetch);
      } catch (e) {
        console.error(`setup exercises download failed: ${errorLabel(e)}`);
        return json({ error: "Could not download the exercise library from GitHub. Wait a minute and tap Load exercises again." }, 502);
      }
      try {
        const imported = await importExercises(db, list, sha);
        const { exercises } = await getSetupProgress(db, deps.migrationsFolder);
        return json({ ok: true, imported, exercises });
      } catch (e) {
        if (isMissingTable(e)) return json({ error: "Create tables first (step 2), then load the exercises." }, 409);
        return dbFailure("exercises", e);
      }
    },

    async owner(req: Request): Promise<Response> {
      const denied = await guard(req, deps, "stage");
      if (denied) return denied;
      // Otherwise the login would be created but signing in with it would always fail.
      if (!(await signInReady(deps.env))) return json({ error: SIGN_IN_NOT_CONFIGURED }, 503);
      let body: unknown;
      try { body = await req.json(); } catch { return json({ error: "Enter a valid email address." }, 400); }
      try {
        const result = await createOwner(deps.getDb(), body);
        return json(result.body, result.status);
      } catch (e) {
        if (isMissingTable(e)) return json({ error: "Create tables first (step 2), then create your login." }, 409);
        // Lost a race against another request: the single-owner index (or email unique) said no.
        if (isUniqueViolation(e)) return json({ error: ALREADY_COMPLETE }, 409);
        return dbFailure("owner", e);
      }
    },

    /** Phone-only "forgot password": same proof guard, then a new password for the existing owner. */
    async resetPassword(req: Request): Promise<Response> {
      const denied = await guard(req, deps, "stage");
      if (denied) return denied;
      let body: unknown;
      try { body = await req.json(); } catch { return json({ error: "Enter a new password." }, 400); }
      try {
        const result = await resetOwnerPassword(deps.getDb(), body);
        return json(result.body, result.status);
      } catch (e) {
        if (isMissingTable(e)) return json({ error: "Create tables first (step 2), then you can reset the password." }, 409);
        return dbFailure("reset-password", e); // a code only: never the password or the new hash
      }
    },
  };
}
