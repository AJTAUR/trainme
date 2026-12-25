// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE, createSessionToken } from "@/lib/session";
import { middleware } from "./middleware";

const run = (path: string) => middleware(new NextRequest(new URL(path, "https://app.example")));
const passes = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("middleware public allowlist (setup is guarded by its token, not the session)", () => {
  it.each(["/setup", "/api/setup/status", "/api/setup/migrate", "/api/setup/exercises", "/api/setup/owner", "/api/setup/reset-password", "/login"])(
    "%s is public", async (path) => {
      expect(passes(await run(path))).toBe(true);
    },
  );

  it.each([
    "/setup/x", "/api/setup", "/api/setup/", "/api/setup/other", "/api/setup/migrate/..", "/api/setup/migrate/x",
    "/api/setup%2Fmigrate", "/api/setup/status%2F..", "/setupx", "/api/setup/ownerx", "/api/account/password",
    "/api/setup/reset-password/", "/api/setup/reset-password/x", "/api/setup/reset-password/..", "/api/setup/reset-passwordx",
    "/api/setup/reset-password%2F..", "/api/setup/reset-password%2Fx", "/api/setup/Reset-Password", "/api/setup/reset",
    "/api/setup//reset-password", "/api/setup/x/../reset-password/x",
  ])("%s is NOT public", async (path) => {
    const res = await run(path);
    expect(passes(res)).toBe(false);
    expect([401, 307]).toContain(res.status);
  });

  it("changing the password without a session is 401", async () => {
    const res = await middleware(new NextRequest("https://app.example/api/account/password", { method: "POST" }));
    expect(res.status).toBe(401);
  });

  it.each(["GET", "POST"])("the database update endpoint needs a session: %s without one, or with a forged one, is 401", async (method) => {
    vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
    const send = (path: string, cookie?: string) =>
      middleware(new NextRequest(`https://app.example${path}`, { method, headers: cookie ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {} }));
    for (const path of ["/api/account/migrate", "/api/account/migrate/", "/api/account/migrate/x"]) expect((await send(path)).status, path).toBe(401);
    expect((await send("/api/account/migrate", "forged.token.value")).status).toBe(401);
    expect(passes(await send("/api/account/migrate", await createSessionToken("u")))).toBe(true);
    vi.unstubAllEnvs();
  });

  it.each(["/api/templates/import", "/api/exercises/custom", "/api/workouts", "/api/workouts/upcoming"])("%s needs a session", async (path) => {
    expect((await run(path)).status).toBe(401);
  });
});
