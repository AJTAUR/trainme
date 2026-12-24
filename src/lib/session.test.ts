// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT } from "jose";
import { createSessionToken, resolveSessionKey, verifySessionToken } from "./session";

const HOST = "aws-0-us-east-1.pooler.supabase.com";
const url = (password: string, { user = "postgres.abcdefghijklmnop", host = HOST, query = "" } = {}) =>
  `postgresql://${user}:${password}@${host}:6543/postgres${query}`;
const URL_A = url("FakePassw0rd123");
const SECRET = "test-secret-test-secret-test-secret-1234";

/** Sets the whole session-related environment (anything not named is unset). */
function setEnv(env: { SESSION_SECRET?: string; DATABASE_URL?: string; POSTGRES_URL?: string }) {
  for (const k of ["SESSION_SECRET", "DATABASE_URL", "POSTGRES_URL"] as const) vi.stubEnv(k, env[k]);
}
beforeEach(() => setEnv({}));
afterEach(() => vi.unstubAllEnvs());

/** Signs under one environment, verifies under another. */
async function crosses(a: Parameters<typeof setEnv>[0], b: Parameters<typeof setEnv>[0]): Promise<boolean> {
  setEnv(a);
  const token = await createSessionToken("u-1");
  setEnv(b);
  return (await verifySessionToken(token)) !== null;
}

describe("session key derived from the database credentials (no SESSION_SECRET)", () => {
  it("signs and verifies", async () => {
    setEnv({ DATABASE_URL: URL_A });
    expect(await verifySessionToken(await createSessionToken("u-1"))).toEqual({ userId: "u-1" });
  });

  it("is HMAC-SHA256(user:password@host, 'trainme/session/v1') (pinned: a change would sign everyone out)", async () => {
    setEnv({ DATABASE_URL: url("P4ss%40%3Aw%2Fo%23rd%25") });
    const enc = new TextEncoder();
    const outer = await crypto.subtle.importKey(
      "raw", enc.encode(`postgres.abcdefghijklmnop:P4ss@:w/o#rd%@${HOST}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    const raw = new Uint8Array(await crypto.subtle.sign("HMAC", outer, enc.encode("trainme/session/v1")));
    const token = await new SignJWT({ userId: "u-9" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(raw);
    expect(await verifySessionToken(token)).toEqual({ userId: "u-9" });
  });

  it("does not change with query params, whitespace, or which variable holds the address", async () => {
    const a = { DATABASE_URL: URL_A };
    expect(await crosses(a, { DATABASE_URL: url("FakePassw0rd123", { query: "?sslmode=require&pgbouncer=true&supa=base-pooler.x" }) })).toBe(true);
    expect(await crosses(a, { DATABASE_URL: `${URL_A}\n` })).toBe(true);
    expect(await crosses(a, { POSTGRES_URL: url("FakePassw0rd123", { query: "?supa=base-pooler.x" }) })).toBe(true);
  });

  it("does not depend on how the password is percent-encoded", async () => {
    expect(await crosses({ DATABASE_URL: url("Fake!Passw0rd") }, { DATABASE_URL: url("Fake%21Passw0rd") })).toBe(true);
  });

  it.each([
    ["password", url("OtherPassw0rd123")],
    ["user", url("FakePassw0rd123", { user: "postgres.ponmlkjihgfedcba" })],
    ["host", url("FakePassw0rd123", { host: "aws-0-eu-west-1.pooler.supabase.com" })],
  ])("a different %s does not verify", async (_n, other) => {
    expect(await crosses({ DATABASE_URL: URL_A }, { DATABASE_URL: other })).toBe(false);
  });

  it("caches the key per value", async () => {
    const k = await resolveSessionKey({ DATABASE_URL: URL_A });
    expect(await resolveSessionKey({ DATABASE_URL: URL_A })).toBe(k);
    expect(await resolveSessionKey({ DATABASE_URL: url("OtherPassw0rd123") })).not.toBe(k);
  });
});

describe("explicit SESSION_SECRET", () => {
  it("overrides the derived key and is used as before (raw UTF-8 bytes)", async () => {
    setEnv({ SESSION_SECRET: SECRET, DATABASE_URL: URL_A });
    const token = await new SignJWT({ userId: "u-1" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h")
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifySessionToken(token)).toEqual({ userId: "u-1" });
    expect(await crosses({ SESSION_SECRET: SECRET, DATABASE_URL: URL_A }, { DATABASE_URL: URL_A })).toBe(false);
    expect(await crosses({ SESSION_SECRET: SECRET, DATABASE_URL: URL_A }, { SESSION_SECRET: SECRET, DATABASE_URL: url("OtherPassw0rd123") })).toBe(true);
  });

  it.each([["short"], ["a".repeat(39)], ["   "], [`replace-me-${"x".repeat(40)}`]])(
    "invalid value %j fails loudly instead of falling back to the database", async (bad) => {
      setEnv({ SESSION_SECRET: bad, DATABASE_URL: URL_A });
      await expect(createSessionToken("u")).rejects.toThrow(/SESSION_SECRET must be/);
      await expect(verifySessionToken("x.y.z")).rejects.toThrow(/SESSION_SECRET must be/);
    },
  );

  it("empty counts as unset", async () => {
    expect(await crosses({ SESSION_SECRET: "", DATABASE_URL: URL_A }, { DATABASE_URL: URL_A })).toBe(true);
  });
});

describe("fails closed when there is nothing secret to derive from", () => {
  it.each([
    ["nothing set", undefined],
    ["not a URL", "garbage hunter2hunter2"],
    ["no password", `postgresql://postgres.abc@${HOST}:6543/postgres`],
    ["empty password", url("")],
    ["guessably weak password", url("hunter2hunter2")],
    ["the placeholder still in place", url("[YOUR-PASSWORD]")],
    ["the other placeholder", url("[YOUR-DATABASE-PASSWORD]")],
    ["broken percent-encoding", url("Hunter2hunter2hunter2%zz")],
  ])("%s", async (_n, value) => {
    setEnv({ DATABASE_URL: value });
    const err = await createSessionToken("u").then(() => null, (e: Error) => e);
    expect(err?.message).toMatch(/SESSION_SECRET/);
    expect(err?.message).toMatch(/DATABASE_URL/);
    expect(err?.message).not.toMatch(/hunter2/i);
    await expect(verifySessionToken("x.y.z")).rejects.toThrow(/SESSION_SECRET/);
  });
});

describe("edge runtime", () => {
  it("session.ts and what it imports use no Node built-ins", () => {
    for (const file of ["src/lib/session.ts", "src/db/driver.ts"]) {
      const source = readFileSync(path.resolve(process.cwd(), file), "utf8");
      expect(source).not.toMatch(/node:|require\(|from "(crypto|fs|path|buffer)"|\bBuffer\b/);
      const imports = [...source.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
      expect(imports.filter((i) => !["jose", "@/db/driver"].includes(i))).toEqual([]);
    }
  });
});
