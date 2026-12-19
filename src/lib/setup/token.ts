import { createHash, timingSafeEqual } from "node:crypto";

export const SETUP_TOKEN_MIN_LENGTH = 24;
export const SETUP_TOKEN_HEADER = "x-setup-token";
/** How long a wrong token waits before its 401 (slows guessing). */
export const WRONG_TOKEN_DELAY_MS = 600;

/**
 * The setup token, or null when setup is turned off (unset or shorter than 24 characters).
 * Trimmed first: a value pasted on a phone often carries a trailing space or newline.
 */
export function configuredSetupToken(env: { SETUP_TOKEN?: string }): string | null {
  const t = env.SETUP_TOKEN?.trim();
  return t && t.length >= SETUP_TOKEN_MIN_LENGTH ? t : null;
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** Constant-time comparison: both sides are hashed first, so the buffers always have equal length. */
export function checkSetupToken(provided: string | null | undefined, expected: string): boolean {
  const p = typeof provided === "string" ? provided.trim() : "";
  if (p.length === 0) return false;
  return timingSafeEqual(sha256(p), sha256(expected.trim()));
}
