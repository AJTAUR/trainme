// @vitest-environment node
import { describe, expect, it } from "vitest";
import { chooseDriver, cleanPostgresUrl, databaseCredentials, describeTarget, getDatabaseUrl, postgresOptions } from "./driver";

const NEON = "postgres://owner:pw@ep-cool-name-123456.us-east-2.aws.neon.tech/neondb?sslmode=require";
const SUPABASE_POOLER = "postgresql://postgres.abcdefghijklmnop:s3cr3t@aws-0-us-east-1.pooler.supabase.com:6543/postgres";
const SUPABASE_DIRECT = "postgresql://postgres:pw@db.abcdefghijklmnop.supabase.co:5432/postgres";
const LOCAL = "postgres://postgres:pw@localhost:5432/trainme";

describe("getDatabaseUrl (DATABASE_URL, else POSTGRES_URL from Vercel's Supabase integration)", () => {
  it("DATABASE_URL wins over POSTGRES_URL", () => {
    expect(getDatabaseUrl({ DATABASE_URL: SUPABASE_POOLER, POSTGRES_URL: NEON })).toBe(SUPABASE_POOLER);
  });

  it.each([[undefined], [""], ["  \n"]])("POSTGRES_URL is used when DATABASE_URL is %j", (value) => {
    expect(getDatabaseUrl({ DATABASE_URL: value, POSTGRES_URL: SUPABASE_POOLER })).toBe(SUPABASE_POOLER);
  });

  it("undefined when neither is set; the direct and Prisma variants are never used", () => {
    expect(getDatabaseUrl({})).toBeUndefined();
    expect(getDatabaseUrl({ POSTGRES_URL: " " })).toBeUndefined();
    const others = { POSTGRES_URL_NON_POOLING: SUPABASE_DIRECT, POSTGRES_PRISMA_URL: SUPABASE_POOLER };
    expect(getDatabaseUrl(others as Record<string, string>)).toBeUndefined();
  });

  it("drops whitespace pasted around the value", () => {
    expect(getDatabaseUrl({ DATABASE_URL: ` ${SUPABASE_POOLER}\n` })).toBe(SUPABASE_POOLER);
  });
});

describe("databaseCredentials (only a password strong enough to derive secrets from)", () => {
  const withPassword = (pw: string) => ({ DATABASE_URL: `postgresql://postgres.abc:${pw}@aws-0-us-east-1.pooler.supabase.com:6543/postgres` });

  it.each([
    ["16 characters of any kind", "abcdefghijklmnop"],
    ["12 with lowercase, uppercase and a digit", "Abcdefghijk1"],
  ])("accepts %s", (_n, pw) => {
    expect(databaseCredentials(withPassword(pw))).toEqual({ username: "postgres.abc", password: pw, host: "aws-0-us-east-1.pooler.supabase.com" });
  });

  it.each([
    ["15 all lowercase", "abcdefghijklmno"],
    ["11 mixed", "Abcdefghij1"],
    ["12 without an uppercase letter", "abcdefghijk1"],
    ["12 without a lowercase letter", "ABCDEFGHIJK1"],
    ["12 without a digit", "Abcdefghijkl"],
    ["the placeholder", "[YOUR-DATABASE-PASSWORD]"],
    ["a real password left inside the brackets", "[FakePassw0rd12345]"],
    ["padding spaces do not count", "Abcdefghij1%20%20%20%20%20"],
    ["a raw # (breaks the address)", "FakePass#w0rd12345"],
  ])("rejects %s", (_n, pw) => {
    expect(databaseCredentials(withPassword(pw))).toBeNull();
  });
});

describe("chooseDriver", () => {
  it.each([
    ["neon host", { DATABASE_URL: NEON }, "neon-http"],
    ["supabase transaction pooler", { DATABASE_URL: SUPABASE_POOLER }, "postgres-js"],
    ["supabase direct host", { DATABASE_URL: SUPABASE_DIRECT }, "postgres-js"],
    ["POSTGRES_URL alone", { POSTGRES_URL: SUPABASE_POOLER }, "postgres-js"],
    ["localhost", { DATABASE_URL: LOCAL }, "postgres-js"],
    ["pglite flag wins over any URL", { TRAINME_DB_DRIVER: "pglite", DATABASE_URL: NEON }, "pglite"],
    ["pglite flag without a URL", { TRAINME_DB_DRIVER: "pglite" }, "pglite"],
    ["other TRAINME_DB_DRIVER values are ignored (as before)", { TRAINME_DB_DRIVER: "neon", DATABASE_URL: LOCAL }, "postgres-js"],
    ["a host merely containing neon.tech is not neon", { DATABASE_URL: "postgres://u:p@neon.tech.evil.example/db" }, "postgres-js"],
  ] as const)("%s", (_name, env, expected) => {
    expect(chooseDriver(env)).toBe(expected);
  });

  it("throws a clear error for a missing URL (only when asked to choose)", () => {
    expect(() => chooseDriver({})).toThrow(/DATABASE_URL is not set/);
    expect(() => chooseDriver({})).toThrow(/POSTGRES_URL/);
    expect(() => chooseDriver({ DATABASE_URL: "" })).toThrow(/DATABASE_URL is not set/);
  });

  it("throws for an unparsable URL without echoing it", () => {
    let message = "";
    try { chooseDriver({ DATABASE_URL: "not a url hunter2" }); } catch (e) { message = (e as Error).message; }
    expect(message).toMatch(/not a valid postgres/);
    expect(message).not.toMatch(/hunter2/);
  });
});

describe("describeTarget (safe to show: host only)", () => {
  it("returns only the host, never the user or password", () => {
    const t = describeTarget(SUPABASE_POOLER);
    expect(t).toEqual({ host: "aws-0-us-east-1.pooler.supabase.com" });
    expect(JSON.stringify(t)).not.toMatch(/s3cr3t|abcdefghijklmnop/);
  });

  it("throws without echoing an unparsable or missing value", () => {
    expect(() => describeTarget(undefined)).toThrow(/DATABASE_URL is not set/);
    expect(() => describeTarget("x hunter2")).toThrow(/not a valid postgres/);
    expect(() => describeTarget("x hunter2")).not.toThrow(/hunter2/);
  });
});

describe("postgresOptions (serverless + Supabase transaction pooler)", () => {
  it("disables prepared statements and keeps a single connection", () => {
    const o = postgresOptions(SUPABASE_POOLER);
    expect(o.prepare).toBe(false);
    expect(o.max).toBe(1);
    expect(o.idle_timeout).toBe(20);
    expect(o.connect_timeout).toBe(10);
  });

  it("requires SSL for a remote host", () => {
    expect(postgresOptions(SUPABASE_POOLER).ssl).toBe("require");
    expect(postgresOptions(SUPABASE_DIRECT).ssl).toBe("require");
  });

  it("does not force SSL for localhost / 127.0.0.1", () => {
    expect(postgresOptions(LOCAL).ssl).toBeUndefined();
    expect(postgresOptions("postgres://u:p@127.0.0.1:5432/db").ssl).toBeUndefined();
  });
});

describe("cleanPostgresUrl (drop ORM-only query params postgres-js would send as startup parameters)", () => {
  it("removes pgbouncer/connection_limit/pool_timeout/schema/statement_cache_size, keeps sslmode", () => {
    const u = new URL(cleanPostgresUrl(`${SUPABASE_POOLER}?pgbouncer=true&connection_limit=1&pool_timeout=0&schema=public&statement_cache_size=0&sslmode=require`));
    expect([...u.searchParams.keys()]).toEqual(["sslmode"]);
    expect(u.hostname).toBe("aws-0-us-east-1.pooler.supabase.com");
  });

  it("removes supa (added by the Vercel Supabase integration), keeps sslmode", () => {
    expect(cleanPostgresUrl(`${SUPABASE_POOLER}?sslmode=require&supa=base-pooler.x`)).toBe(`${SUPABASE_POOLER}?sslmode=require`);
  });

  it("leaves a plain pooler URL unchanged", () => {
    expect(cleanPostgresUrl(SUPABASE_POOLER)).toBe(SUPABASE_POOLER);
  });

  it("keeps a URL-encoded password exactly", () => {
    const url = "postgresql://postgres.abc:p%40ss%3Aw%2Fo%23rd%25@aws-0-us-east-1.pooler.supabase.com:6543/postgres?pgbouncer=true";
    const cleaned = cleanPostgresUrl(url);
    expect(cleaned).toBe("postgresql://postgres.abc:p%40ss%3Aw%2Fo%23rd%25@aws-0-us-east-1.pooler.supabase.com:6543/postgres");
    expect(new URL(cleaned).password).toBe("p%40ss%3Aw%2Fo%23rd%25");
  });

  it("throws without echoing an invalid URL", () => {
    expect(() => cleanPostgresUrl("x hunter2")).toThrow(/not a valid postgres/);
    expect(() => cleanPostgresUrl("x hunter2")).not.toThrow(/hunter2/);
  });
});
