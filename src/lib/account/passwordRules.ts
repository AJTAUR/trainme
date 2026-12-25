/**
 * The one rule set for NEW passwords (change password, setup owner, reset, seed:user). Client-safe:
 * no node imports. Logins and "current password" fields are never checked here (existing hashes
 * stay valid). bcrypt reads only the first 72 bytes, so more than that is refused instead of
 * silently ignored. Messages never contain the password.
 */
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_TOO_SHORT = `Use at least ${PASSWORD_MIN} characters.`;
export const PASSWORD_TOO_LONG = `Use a shorter password (at most ${PASSWORD_MAX_BYTES} bytes; emoji and accented letters count as more).`;
export const PASSWORD_REPEATED = "Do not use one repeated character.";
export const PASSWORD_IS_EMAIL_NAME = "Do not use your email name as the password.";

/** Length in Unicode code points (one emoji counts as one). */
export const passwordLength = (password: string): number => [...password].length;
/** Length in UTF-8 bytes, what bcrypt actually reads. */
export const passwordBytes = (password: string): number => new TextEncoder().encode(password).length;

/**
 * What is wrong with a new password on its own, or null. Always: minimum code points, 72-byte cap.
 * `strict` adds the repeated-character rule and, with `email`, the email-name rule.
 */
export function newPasswordProblem(password: unknown, opts: { strict?: boolean; email?: string } = {}): string | null {
  if (typeof password !== "string" || passwordLength(password) < PASSWORD_MIN) return PASSWORD_TOO_SHORT;
  if (passwordBytes(password) > PASSWORD_MAX_BYTES) return PASSWORD_TOO_LONG;
  if (opts.strict) {
    if (new Set(password).size === 1) return PASSWORD_REPEATED;
    if (opts.email && password.toLowerCase() === opts.email.split("@")[0].toLowerCase()) return PASSWORD_IS_EMAIL_NAME;
  }
  return null;
}
