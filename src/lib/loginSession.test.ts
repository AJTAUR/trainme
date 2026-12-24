// @vitest-environment node
// Login route -> cookie -> middleware, with only the database address configured.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/login/route";
import { getDb, resetDbForTests } from "@/db/client";
import { users } from "@/db/schema";
import { middleware } from "@/middleware";
import { hashPassword } from "./auth";

// Only the session key comes from this address; queries go to the local PGlite driver.
const url = (password: string) => `postgresql://postgres.abcdefghijklmnop:${password}@aws-0-us-east-1.pooler.supabase.com:6543/postgres`;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "trainme-login-"));
  resetDbForTests();
  vi.stubEnv("TRAINME_DB_DRIVER", "pglite");
  vi.stubEnv("TRAINME_PGLITE_DIR", dir);
  vi.stubEnv("SESSION_SECRET", undefined);
  vi.stubEnv("POSTGRES_URL", undefined);
  vi.stubEnv("DATABASE_URL", url("FakePassw0rd123"));
  await getDb().insert(users).values({ email: "owner@example.com", passwordHash: await hashPassword("correct horse battery") });
}, 30_000);
afterAll(() => {
  vi.unstubAllEnvs();
  resetDbForTests();
  rmSync(dir, { recursive: true, force: true });
});

it("logs in without SESSION_SECRET; changing the database password signs out once", async () => {
  const res = await login(new Request("https://app.example/api/login", {
    method: "POST", body: JSON.stringify({ email: "owner@example.com", password: "correct horse battery" }),
  }));
  expect(res.status).toBe(200);
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  const open = (headers: Record<string, string>) => middleware(new NextRequest("https://app.example/api/sessions", { headers }));

  expect((await open({ cookie })).headers.get("x-middleware-next")).toBe("1");
  expect((await open({})).status).toBe(401);

  vi.stubEnv("DATABASE_URL", url("OtherPassw0rd123"));
  expect((await open({ cookie })).status).toBe(401);
});
