// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * TrainMe v2 is light only (design spec 2026-12-25), whatever the phone's Light/Dark setting.
 * Tailwind's `dark:` follows prefers-color-scheme, so a `dark:` variant would flip parts of the UI
 * dark on an iPhone in Dark Mode. The old dark slate palette (slate-800/900/950 surfaces, near-white
 * slate text, white translucent surfaces) renders unreadable on the light background. Keep them out;
 * use the tokens from globals.css (bg-canvas, bg-surface, text-ink, text-muted, border-line, ...).
 * (v1 also forbade the neutral palette and required a dark scheme; both were dropped on purpose.)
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
  [/\bdark:/, "`dark:` variant (follows the phone's appearance, the app is light only)"],
  [/\bbg-white\/\d+/, "translucent white surface (use bg-surface)"],
  [/\b(?:bg|from|to|via)-slate-(?:700|800|900|950)\b/, "old dark slate surface (use bg-surface / bg-canvas / bg-chip)"],
  [/\btext-slate-(?:50|100|200)\b/, "near-white slate text (use text-ink)"],
  [/\bcolor-scheme:\s*dark/, "dark color scheme"],
];

describe("light-only styling", () => {
  it("app source has no dark-mode or old dark-palette classes", () => {
    const problems: string[] = [];
    for (const file of sourceFiles(SRC)) {
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        for (const [re, why] of FORBIDDEN) if (re.test(line)) problems.push(`${path.relative(SRC, file)}:${i + 1} ${why}`);
      });
    }
    expect(problems).toEqual([]);
  });

  it("declares a light color scheme for native controls", () => {
    expect(readFileSync(path.join(SRC, "app/globals.css"), "utf8")).toMatch(/color-scheme:\s*light/);
    expect(readFileSync(path.join(SRC, "app/layout.tsx"), "utf8")).toMatch(/colorScheme:\s*"light"/);
  });

  it("keeps the design tokens from the spec", () => {
    const css = readFileSync(path.join(SRC, "app/globals.css"), "utf8").toLowerCase();
    for (const hex of ["#f3f5f7", "#ffffff", "#101828", "#667085", "#e4e7ec", "#0e4f55", "#12a594", "#f97316", "#16a34a", "#e6f4fa", "#0b4a6f", "#eef2f6", "#fff6e0"]) {
      expect(css).toContain(hex);
    }
    expect(css).toMatch(/--safe-top:\s*env\(safe-area-inset-top,\s*0px\)/);
    expect(css).toMatch(/--safe-bottom:\s*env\(safe-area-inset-bottom,\s*0px\)/);
  });
});
