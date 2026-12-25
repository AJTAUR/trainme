import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// The temp dir is created once in the main process; workers inherit it through the environment.
const pgliteDir = (process.env.TRAINME_PGLITE_DIR ||= mkdtempSync(path.join(os.tmpdir(), "trainme-e2e-")));
const port = Number(process.env.E2E_PORT || 3137);
const baseURL = `http://localhost:${port}`;
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  // "layout" runs after "smoke" so it sees a populated account (schedule, a workout, a finished session).
  projects: [
    { name: "smoke", testMatch: "smoke.spec.ts" },
    { name: "layout", testMatch: "layout.spec.ts", dependencies: ["smoke"] },
    { name: "week", testMatch: "week.spec.ts", dependencies: ["smoke"] },
    { name: "gestures", testMatch: "gestures.spec.ts", dependencies: ["smoke", "layout", "week"] },
    { name: "player", testMatch: "player.spec.ts", dependencies: ["smoke", "gestures"] },
  ],
  use: {
    baseURL,
    viewport: { width: 390, height: 844 },
    userAgent: IPHONE_UA,
    isMobile: true,
    hasTouch: true,
    trace: "off",
    launchOptions: {
      executablePath: process.env.E2E_CHROMIUM_PATH || "/opt/pw-browsers/chromium",
      args: ["--no-sandbox"],
    },
  },
  webServer: {
    command: `npx next dev --port ${port}`,
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      TRAINME_DB_DRIVER: "pglite",
      TRAINME_PGLITE_DIR: pgliteDir,
      SESSION_SECRET: "e2e-only-session-secret-not-for-real-use-0123456789",
      OWNER_EMAIL: "test@example.com",
    },
  },
});
