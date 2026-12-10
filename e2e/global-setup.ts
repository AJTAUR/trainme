import { execFileSync } from "node:child_process";
import path from "node:path";

export default async function globalSetup() {
  if (!process.env.TRAINME_PGLITE_DIR) throw new Error("TRAINME_PGLITE_DIR is not set (playwright.config.ts sets it)");
  // Separate process (tsx): it fully closes the PGlite directory before the app opens it.
  execFileSync("npx", ["tsx", path.resolve(__dirname, "seed.ts")], { stdio: "inherit", env: process.env });
}
