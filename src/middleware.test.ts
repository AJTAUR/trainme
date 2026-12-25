// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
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
});
