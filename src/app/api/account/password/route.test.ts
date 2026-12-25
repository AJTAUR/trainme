// @vitest-environment node
// Real route files: log in, change the password with the session cookie, log in again.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { POST as login } from "@/app/api/login/route";
import { eq } from "drizzle-orm";
import * as client from "@/db/client";
import { users } from "@/db/schema";
import { SESSION_COOKIE, createSessionToken, hashPassword, verifySessionToken } from "@/lib/auth";
import { POST } from "./route";

const OLD = "fake-old-password-1";
const NEW = "fake-new-password-2";
let dir: string;
let userId: string;

beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "trainme-account-"));
  client.resetDbForTests();
  vi.stubEnv("TRAINME_DB_DRIVER", "pglite");
  vi.stubEnv("TRAINME_PGLITE_DIR", dir);
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  const [u] = await client.getDb().insert(users).values({ email: "owner@example.com", passwordHash: await hashPassword(OLD) }).returning();
  userId = u.id;
}, 30_000);
afterEach(() => vi.restoreAllMocks());
afterAll(() => { vi.unstubAllEnvs(); client.resetDbForTests(); rmSync(dir, { recursive: true, force: true }); });

const db = () => client.getDb();
const signIn = (password: string) =>
  login(new Request("https://app.example/api/login", { method: "POST", body: JSON.stringify({ email: "owner@example.com", password }) }));
const post = async (body: string, token?: string) =>
  POST(new NextRequest("https://app.example/api/account/password", {
    method: "POST", body, headers: token ? { cookie: `${SESSION_COOKIE}=${token}` } : {},
  }));

it("no or invalid session: 401 without touching the database", async () => {
  const getDb = vi.spyOn(client, "getDb");
  const body = JSON.stringify({ currentPassword: OLD, newPassword: NEW });
  expect((await post(body)).status).toBe(401);
  expect((await post(body, "garbage")).status).toBe(401);
  expect(getDb).not.toHaveBeenCalled();
});

it("malformed JSON is a 400", async () => {
  expect((await post("{not json", await createSessionToken(userId))).status).toBe(400);
});

it("a database error is a generic 500 and logs no message (it could contain the new hash)", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(client, "getDb").mockImplementation(() => { throw Object.assign(new Error("secret-detail"), { code: "ECONNREFUSED" }); });
  const res = await post(JSON.stringify({ currentPassword: OLD, newPassword: NEW }), await createSessionToken(userId));
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: "Could not change the password. Try again in a minute." });
  expect(JSON.stringify(log.mock.calls)).toContain("ECONNREFUSED");
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/secret-detail|fake-/);
});

it("a failed change sets no cookie and echoes no password", async () => {
  const res = await post(JSON.stringify({ currentPassword: "fake-wrong-password", newPassword: NEW }), await createSessionToken(userId));
  expect(res.status).toBe(401);
  expect(res.headers.get("set-cookie")).toBeNull();
  expect(await res.text()).not.toMatch(/fake-/);
});

it.each([
  ["development", false],
  ["production", true],
])("the re-issued cookie is HttpOnly, SameSite=lax, Path=/, 30 days (NODE_ENV=%s: Secure=%s)", async (env, secure) => {
  vi.stubEnv("NODE_ENV", env);
  try {
    const res = await post(JSON.stringify({ currentPassword: OLD, newPassword: NEW }), await createSessionToken(userId));
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).toMatch(/Max-Age=2592000/i);
    expect(/;\s*Secure/i.test(cookie)).toBe(secure);
  } finally {
    vi.stubEnv("NODE_ENV", "test");
    await db().update(users).set({ passwordHash: await hashPassword(OLD) }).where(eq(users.id, userId));
  }
});

it("login never caps the password: a legacy 100-character password still signs in", async () => {
  const legacy = "fake-legacy-".repeat(9);
  await db().update(users).set({ passwordHash: await hashPassword(legacy) }).where(eq(users.id, userId));
  try {
    expect((await signIn(legacy)).status).toBe(200);
  } finally {
    await db().update(users).set({ passwordHash: await hashPassword(OLD) }).where(eq(users.id, userId));
  }
});

it("changes the password, renews this device's cookie; login works with the new password only", async () => {
  expect((await signIn(OLD)).status).toBe(200);
  const res = await post(JSON.stringify({ currentPassword: OLD, newPassword: NEW }), await createSessionToken(userId));
  expect(res.status).toBe(200);
  expect(await res.text()).toBe('{"ok":true}');
  const cookie = res.headers.get("set-cookie")!;
  expect(cookie).toMatch(/HttpOnly/i);
  expect(await verifySessionToken(cookie.split(";")[0].slice(SESSION_COOKIE.length + 1))).toEqual({ userId });
  expect((await signIn(OLD)).status).toBe(401);
  expect((await signIn(NEW)).status).toBe(200);
});
