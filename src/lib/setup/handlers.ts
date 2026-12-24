/**
 * The one-time /setup flow (phone-only deploy: no terminal for db:migrate, seed:user or
 * import:exercises). Every handler is guarded by a proof in the x-setup-token header, the database password or the
 * optional SETUP_TOKEN (./token.ts):
 * - no usable proof configured: setup is off (status {disabled:true}, stages 503).
 * - wrong or missing proof: waits ~600 ms, then 401, before touching the database.
 * Route files under src/app/api/setup only wire these to real dependencies (./deps.ts).
 */
import type { Db } from "@/db/client";
import type { DatabaseEnv, DriverName } from "@/db/driver";
import { describeTarget, getDatabaseUrl } from "@/db/driver";
import { fetchExercises, importExercises, type FetchLike } from "@/lib/exerciseImport";
import { describeDbError, errorLabel, isMissingTable, isUniqueViolation } from "./errors";
import { ALREADY_COMPLETE, createOwner } from "./owner";
import { getSetupProgress } from "./status";
import { SETUP_TOKEN_HEADER, WRONG_PROOF_DELAY_MS, checkSetupProof, configuredSetupToken, setupProofs } from "./token";

export type SetupEnv = DatabaseEnv & { SETUP_TOKEN?: string; OWNER_EMAIL?: string };

export type SetupDeps = {
  getDb: () => Db;
  env: SetupEnv;
  /** The driver getDb() uses (picks the matching migrator and how the target is described). */
  driver: () => DriverName;
  /** Applies the drizzle migrations in migrationsFolder to db (idempotent). */
  migrate: (db: Db) => Promise<void>;
  fetch: FetchLike;
  sleep: (ms: number) => Promise<void>;
  lockSha: () => string;
  migrationsFolder: string;
};

const NO_STORE = { "cache-control": "no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

const DISABLED =
  "Setup is turned off because the database is not configured. In Vercel add DATABASE_URL (the Supabase Transaction pooler address, with your database password of at least 8 characters in it) and redeploy.";
const WRONG_PROOF = "That isn't right. Use your Supabase database password.";

/** null = allowed; otherwise the response to send. */
async function guard(req: Request, deps: SetupDeps, kind: "status" | "stage"): Promise<Response | null> {
  const proofs = setupProofs(deps.env);
  if (!proofs) return kind === "status" ? json({ disabled: true }) : json({ error: DISABLED, disabled: true }, 503);
  if (!checkSetupProof(req.headers.get(SETUP_TOKEN_HEADER), proofs)) {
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
        return json({ ...progress, ownerEmailHint: hint, tokenConfigured, target: target(deps) });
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
  };
}
