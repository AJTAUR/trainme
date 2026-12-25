// @vitest-environment node
// Phone-only password reset: POST /api/setup/reset-password through the real setup guard and login handler.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db/client";
import { loginAttempts, users } from "@/db/schema";
import { createTestDb } from "@/db/testDb";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { createSetupHandlers, type SetupDeps } from "./handlers";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { POST as login } from "@/app/api/login/route";

const TOKEN = "fake-setup-token-0123456789abc";
const OLD = "fake-old-password-1";
const NEW = "fake-new-password-2";
const EMAIL = "example.owner@example.com";
let clock: Date;
let sleep: ReturnType<typeof vi.fn<(ms: number) => Promise<void>>>;
let handlers: ReturnType<typeof createSetupHandlers>;

const hash = async () => (await db.select().from(users))[0].passwordHash;
const reset = (body: unknown, token: string | null = TOKEN) =>
  handlers.resetPassword(new Request("https://app.example/api/setup/reset-password", {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { "x-setup-token": token } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));
const signIn = (password: string) =>
  login(new Request("https://app.example/api/login", { method: "POST", body: JSON.stringify({ email: EMAIL, password }) }));

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-1234");
  db = await createTestDb();
  clock = new Date("2026-12-25T10:00:00Z");
  sleep = vi.fn<(ms: number) => Promise<void>>(async () => {});
  const deps: SetupDeps = {
    getDb: () => db, env: { SETUP_TOKEN: TOKEN, SESSION_SECRET: "test-secret-test-secret-test-secret-1234" }, driver: () => "postgres-js",
    migrate: async () => {}, fetch: async () => { throw new Error("no network"); }, sleep, now: () => clock,
    lockSha: () => "x", migrationsFolder: "drizzle",
  };
  handlers = createSetupHandlers(deps);
}, 20_000);

const addOwner = async () => { await db.insert(users).values({ email: EMAIL, passwordHash: await hashPassword(OLD) }); };

describe("reset-password", () => {
  it.each([["a wrong proof", "wrong-token-wrong-token-wrong"], ["no proof", null]])("%s: 401 after the delay, password unchanged", async (_n, proof) => {
    await addOwner();
    const before = await hash();
    const r = await reset({ newPassword: NEW }, proof);
    expect(r.status).toBe(401);
    expect(sleep).toHaveBeenCalledWith(600);
    expect(await hash()).toBe(before);
    expect(await verifyPassword(OLD, await hash())).toBe(true);
  });

  it("the right proof resets: the old password stops working, the new one works, and so does the real login", async () => {
    await addOwner();
    expect((await signIn(OLD)).status).toBe(200);
    const r = await reset({ newPassword: NEW });
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('{"ok":true}');
    expect(await verifyPassword(OLD, await hash())).toBe(false);
    expect(await verifyPassword(NEW, await hash())).toBe(true);
    expect((await signIn(OLD)).status).toBe(401);
    expect((await signIn(NEW)).status).toBe(200);
  });

  it("clears the login throttle for the owner (no matter which address) and the change-password counter", async () => {
    await addOwner();
    const [owner] = await db.select().from(users);
    const other = "someone@example.com|1.2.3.4";
    await db.insert(loginAttempts).values([
      { key: `${EMAIL}|9.9.9.9`, attemptedAt: clock }, { key: `${EMAIL}|unknown`, attemptedAt: clock },
      { key: `pw:${owner.id}`, attemptedAt: clock }, { key: other, attemptedAt: clock }, { key: "setup:global", attemptedAt: clock },
    ]);
    expect((await reset({ newPassword: NEW })).status).toBe(200);
    expect((await db.select().from(loginAttempts)).map((a) => a.key).sort()).toEqual([other, "setup:global"].sort());
  });

  it("no owner yet: 409 pointing to setup, nothing created", async () => {
    const r = await reset({ newPassword: NEW });
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/no login yet.*create/i);
    expect(await db.select().from(users)).toEqual([]);
  });

  it.each([
    ["too short", "short-9ch", /at least 10 characters/],
    ["5 emoji", "\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}", /at least 10 characters/],
    ["73 bytes", "ab".repeat(36) + "c", /at most 72 bytes/],
    ["multibyte over 72 bytes", "\u00e9\u00e8".repeat(19), /at most 72 bytes/],
    ["one repeated character", "z".repeat(12), /one repeated character/],
    ["the email name", "Example.Owner", /email name/],
    ["not a string", 1234567890123, /at least 10 characters/],
    ["missing", undefined, /at least 10 characters/],
  ])("invalid new password (%s): 400, nothing changes, nothing echoed", async (_n, value, message) => {
    await addOwner();
    const before = await hash();
    const r = await reset({ newPassword: value });
    expect(r.status).toBe(400);
    const text = await r.text();
    expect(JSON.parse(text).error).toMatch(message);
    if (typeof value === "string") expect(text).not.toContain(value);
    expect(await hash()).toBe(before);
  });

  it("accepts exactly 72 bytes", async () => {
    await addOwner();
    expect((await reset({ newPassword: "ab".repeat(36) })).status).toBe(200);
  });

  it("malformed JSON is a 400", async () => {
    await addOwner();
    expect((await reset("{not json")).status).toBe(400);
  });

  it("after 5 wrong proofs even the right proof gets 429 and the password is untouched", async () => {
    await addOwner();
    const before = await hash();
    for (let i = 0; i < 5; i++) expect((await reset({ newPassword: NEW }, "wrong-token-wrong-token-wrong")).status).toBe(401);
    const locked = await reset({ newPassword: NEW });
    expect(locked.status).toBe(429);
    expect(await hash()).toBe(before);
    clock = new Date(clock.getTime() + 15 * 60_000);
    expect((await reset({ newPassword: NEW })).status).toBe(200);
  }, 20_000);

  it("disabled when no proof is configured: 503", async () => {
    await addOwner();
    const off = createSetupHandlers({ ...(handlersDeps()), env: {} });
    const r = await off.resetPassword(new Request("https://app.example/x", {
      method: "POST", headers: { "x-setup-token": TOKEN }, body: JSON.stringify({ newPassword: NEW }),
    }));
    expect(r.status).toBe(503);
    expect(await verifyPassword(OLD, await hash())).toBe(true);
  });

  it("the database password also works as the proof", async () => {
    await addOwner();
    const dbPw = "Fake1234567890Abcdef";
    const h2 = createSetupHandlers({
      ...handlersDeps(),
      env: { DATABASE_URL: `postgresql://postgres.abc:${dbPw}@aws-0-us-east-1.pooler.supabase.com:6543/postgres` },
    });
    const r = await h2.resetPassword(new Request("https://app.example/x", {
      method: "POST", headers: { "x-setup-token": dbPw }, body: JSON.stringify({ newPassword: NEW }),
    }));
    expect(r.status).toBe(200);
  });

  it("a database failure is a generic 502 that logs a code only, never the password", async () => {
    await addOwner();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = createSetupHandlers({ ...handlersDeps(), getDb: () => { throw Object.assign(new Error(`boom ${NEW}`), { code: "ECONNREFUSED" }); } });
    const r = await broken.resetPassword(new Request("https://app.example/x", {
      method: "POST", headers: { "x-setup-token": TOKEN }, body: JSON.stringify({ newPassword: NEW }),
    }));
    expect(r.status).toBe(502);
    expect(await r.text()).not.toContain(NEW);
    expect(JSON.stringify(log.mock.calls)).not.toContain(NEW);
    log.mockRestore();
  });

  it("the route file has the same exports as its siblings", async () => {
    const mod = await import("@/app/api/setup/reset-password/route");
    const sibling = await import("@/app/api/setup/owner/route");
    expect({ runtime: mod.runtime, dynamic: mod.dynamic, maxDuration: mod.maxDuration })
      .toEqual({ runtime: sibling.runtime, dynamic: sibling.dynamic, maxDuration: sibling.maxDuration });
    expect(typeof mod.POST).toBe("function");
  });
});

function handlersDeps(): SetupDeps {
  return {
    getDb: () => db, env: { SETUP_TOKEN: TOKEN }, driver: () => "postgres-js", migrate: async () => {},
    fetch: async () => { throw new Error("no network"); }, sleep, now: () => clock, lockSha: () => "x", migrationsFolder: "drizzle",
  };
}
