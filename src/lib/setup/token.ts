/**
 * What proves that a /setup request comes from the owner: the database password (they typed it into
 * the database address themselves), or the optional SETUP_TOKEN.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { databaseCredentials, type DatabaseEnv } from "@/db/driver";

export const SETUP_TOKEN_MIN_LENGTH = 24;
/** Carries whatever was typed: the database password or the setup token. */
export const SETUP_TOKEN_HEADER = "x-setup-token";
/** How long a wrong proof waits before its 401 (slows guessing). */
export const WRONG_PROOF_DELAY_MS = 600;

/**
 * The optional setup token, or null when it is unset or shorter than 24 characters.
 * Trimmed first: a value pasted on a phone often carries a trailing space or newline.
 */
export function configuredSetupToken(env: { SETUP_TOKEN?: string }): string | null {
  const t = env.SETUP_TOKEN?.trim();
  return t && t.length >= SETUP_TOKEN_MIN_LENGTH ? t : null;
}

export type SetupProofs = { token: string | null; dbPassword: string | null };

/** The accepted proofs, or null when there is none (setup is off). */
export function setupProofs(env: DatabaseEnv & { SETUP_TOKEN?: string }): SetupProofs | null {
  const token = configuredSetupToken(env);
  const dbPassword = databaseCredentials(env)?.password.trim() ?? null;
  return token || dbPassword ? { token, dbPassword } : null;
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest();

/**
 * Constant-time comparison: both sides are hashed first, so the buffers always have equal length.
 * Both proofs are always compared, so timing does not tell which one matched or is configured.
 */
export function checkSetupProof(provided: string | null | undefined, proofs: SetupProofs | null): boolean {
  const p = typeof provided === "string" ? provided.trim() : "";
  const typed = sha256(p);
  const token = proofs?.token ?? "";
  const dbPassword = proofs?.dbPassword ?? "";
  const isToken = timingSafeEqual(typed, sha256(token));
  const isDbPassword = timingSafeEqual(typed, sha256(dbPassword));
  // An unset proof is "", which only an empty input could match.
  return p.length > 0 && (isToken || isDbPassword);
}
