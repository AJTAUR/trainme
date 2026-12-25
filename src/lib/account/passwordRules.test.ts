import { describe, expect, it } from "vitest";
import { PASSWORD_TOO_LONG, newPasswordProblem, passwordBytes, passwordLength } from "./passwordRules";

const TOO_LONG = "Use a shorter password (at most 72 bytes; emoji and accented letters count as more).";

describe("passwordRules", () => {
  it("counts code points for length and utf-8 bytes for the cap", () => {
    expect(passwordLength("\u{1F600}".repeat(5))).toBe(5);
    expect(passwordBytes("\u{1F600}".repeat(5))).toBe(20);
    expect(passwordBytes("\u00e9")).toBe(2);
    expect(PASSWORD_TOO_LONG).toBe(TOO_LONG);
  });

  it("72 bytes are accepted, 73 are refused", () => {
    expect(newPasswordProblem("ab".repeat(36))).toBeNull();
    expect(newPasswordProblem("ab".repeat(36) + "c")).toBe(TOO_LONG);
  });

  it("counts bytes, not characters: 37 two-byte letters (74 bytes) are refused, 36 (72 bytes) pass", () => {
    expect(newPasswordProblem("\u00e9\u00e8".repeat(18))).toBeNull(); // 36 letters, 72 bytes
    expect(newPasswordProblem("\u00e9".repeat(37))).toMatch(/one repeated|shorter/);
    expect(newPasswordProblem("\u00e9\u00e8".repeat(19))).toBe(TOO_LONG); // 38 letters, 76 bytes
    // 19 emoji = 76 bytes but only 19 characters
    expect(newPasswordProblem("\u{1F600}\u{1F601}".repeat(9) + "\u{1F602}")).toBe(TOO_LONG);
  });

  it("minimum 10 is counted in code points: 5 emoji (10 UTF-16 units) no longer pass", () => {
    expect(newPasswordProblem("\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}")).toBe("Use at least 10 characters.");
    expect(newPasswordProblem("\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}\u{1F605}\u{1F606}\u{1F607}\u{1F608}\u{1F609}")).toBeNull();
    expect(newPasswordProblem("a".repeat(9) + "b")).toBeNull();
    expect(newPasswordProblem("short-9ch")).toBe("Use at least 10 characters.");
    expect(newPasswordProblem(undefined)).toBe("Use at least 10 characters.");
    expect(newPasswordProblem(1234567890123)).toBe("Use at least 10 characters.");
  });

  it("strict mode adds the repeated-character and email-name rules", () => {
    expect(newPasswordProblem("a".repeat(12))).toBeNull();
    expect(newPasswordProblem("a".repeat(12), { strict: true })).toBe("Do not use one repeated character.");
    expect(newPasswordProblem("\u{1F600}".repeat(12), { strict: true })).toBe("Do not use one repeated character.");
    expect(newPasswordProblem("Example.Owner", { strict: true, email: "example.owner@example.com" })).toBe("Do not use your email name as the password.");
    expect(newPasswordProblem("Example.Owner", { strict: true })).toBeNull();
  });
});
