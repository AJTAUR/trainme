// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The app is always dark (slate palette), whatever the phone's Light/Dark setting.
 * Tailwind's `dark:` follows prefers-color-scheme, so a `dark:` variant or a light
 * neutral/white surface renders white-on-white in iOS Light Mode. Keep them out.
 */
const SRC = path.resolve(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const FORBIDDEN: [RegExp, string][] = [
  [/\bdark:/, "`dark:` variant (follows the phone's appearance, the app is always dark)"],
  [/\bbg-white\/\d+/, "translucent white surface"],
  [/\b(?:bg|border|text|placeholder|from|to|ring)-neutral-\d+/, "neutral palette (use slate)"],
];

describe("dark-only styling", () => {
  it("app source has no light-mode-dependent classes", () => {
    const problems: string[] = [];
    for (const file of sourceFiles(SRC)) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        for (const [re, why] of FORBIDDEN) if (re.test(line)) problems.push(`${path.relative(SRC, file)}:${i + 1} ${why}`);
      });
    }
    expect(problems).toEqual([]);
  });

  it("declares a dark color scheme for native controls", () => {
    expect(readFileSync(path.join(SRC, "app/globals.css"), "utf8")).toMatch(/color-scheme:\s*dark/);
    expect(readFileSync(path.join(SRC, "app/layout.tsx"), "utf8")).toMatch(/colorScheme:\s*"dark"/);
  });
});
