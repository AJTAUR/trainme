// @vitest-environment node
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { count, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/db/schema";
import { exerciseBank, loginAttempts, settings, users } from "@/db/schema";
import type { Db } from "@/db/client";
import { verifyPassword } from "@/lib/auth";
import type { SourceExercise } from "@/lib/exerciseImport";
import { checkSetupProof, configuredSetupToken, setupProofs } from "./token";
import { createSetupHandlers, type SetupDeps } from "./handlers";
import { describeDbError } from "./errors";

const TOKEN = "a-very-long-setup-token-123456";
const SHA = "1932bd844ae839ec2d9bcdc95be43f49636ee0d4";
const PASSWORD = "correct horse battery";
const FIXTURE: SourceExercise[] = [
  { id: "A_Curl", name: "A Curl", primaryMuscles: ["biceps"], images: ["A_Curl/0.jpg"] },
  { id: "B_Squat", name: "B Squat", primaryMuscles: ["quadriceps"], images: [] },
];

function freshDb(): Db {
  return drizzle(new PGlite(), { schema }) as unknown as Db;
}

function makeDeps(db: Db, over: Partial<SetupDeps> = {}) {
  const fetchSpy = vi.fn(async (url: string) => {
    void url;
    return { ok: true, status: 200, json: async () => FIXTURE };
  });
  const sleep = vi.fn(async (ms: number) => { void ms; });
  const deps: SetupDeps = {
    getDb: () => db,
    env: { SETUP_TOKEN: TOKEN, OWNER_EMAIL: "Owner@Example.com", DATABASE_URL: "postgresql://postgres.abc:s3cr3tPassw0rd@aws-0-us-east-1.pooler.supabase.com:6543/postgres" },
    driver: () => "postgres-js",
    migrate: (d) => migrate(d as never, { migrationsFolder: path.resolve(process.cwd(), "drizzle") }),
    fetch: fetchSpy,
    sleep,
    now: () => new Date(),
    lockSha: () => SHA,
    migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    ...over,
  };
  return { deps, fetchSpy, sleep, handlers: createSetupHandlers(deps) };
}

function req(method: "GET" | "POST", token?: string | null, body?: unknown): Request {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers["x-setup-token"] = token;
  return new Request("https://app.example/api/setup/x", { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function tableExists(db: Db, name: string): Promise<boolean> {
  const res = (await db.execute(sql`select to_regclass(${`public.${name}`}) as t`)) as unknown as { rows: { t: string | null }[] };
  return res.rows[0].t !== null;
}

describe("setup token", () => {
  it("is configured only when 24+ characters", () => {
    expect(configuredSetupToken({})).toBeNull();
    expect(configuredSetupToken({ SETUP_TOKEN: "short" })).toBeNull();
    expect(configuredSetupToken({ SETUP_TOKEN: "x".repeat(23) })).toBeNull();
    expect(configuredSetupToken({ SETUP_TOKEN: "x".repeat(24) })).toBe("x".repeat(24));
  });

  it("ignores whitespace pasted around the token (env and header), length checked after trimming", () => {
    expect(configuredSetupToken({ SETUP_TOKEN: `${TOKEN}\n` })).toBe(TOKEN);
    expect(configuredSetupToken({ SETUP_TOKEN: `  ${TOKEN} ` })).toBe(TOKEN);
    expect(configuredSetupToken({ SETUP_TOKEN: `${"x".repeat(23)} ` })).toBeNull();
    const proofs = setupProofs({ SETUP_TOKEN: TOKEN });
    expect(checkSetupProof(` ${TOKEN}\t`, proofs)).toBe(true);
    expect(checkSetupProof("   ", proofs)).toBe(false);
  });

  it("an env token with a trailing newline still unlocks setup", async () => {
    const { handlers } = makeDeps(freshDb(), { env: { SETUP_TOKEN: `${TOKEN}\n`, DATABASE_URL: "postgresql://u:p@db.example.com:6543/postgres" } });
    expect((await handlers.status(req("GET", TOKEN))).status).toBe(200);
  });

  it("compares in constant time on hashes (any length works, only the exact token matches)", () => {
    const proofs = setupProofs({ SETUP_TOKEN: TOKEN });
    expect(checkSetupProof(TOKEN, proofs)).toBe(true);
    expect(checkSetupProof(`${TOKEN}x`, proofs)).toBe(false);
    expect(checkSetupProof("", proofs)).toBe(false);
    expect(checkSetupProof(null, proofs)).toBe(false);
  });
});

describe("setup proof: the database password, or the optional SETUP_TOKEN", () => {
  const DB_PASSWORD = "FakePassw0rd123";
  const dbUrl = (password: string) => `postgresql://postgres.abcdefghijklmnop:${password}@aws-0-us-east-1.pooler.supabase.com:6543/postgres`;

  it.each([
    ["DATABASE_URL", { DATABASE_URL: dbUrl(DB_PASSWORD) }],
    ["POSTGRES_URL", { POSTGRES_URL: `${dbUrl(DB_PASSWORD)}?sslmode=require&supa=base-pooler.x` }],
    ["a too-short SETUP_TOKEN alongside", { SETUP_TOKEN: "short", DATABASE_URL: dbUrl(DB_PASSWORD) }],
  ])("the database password alone runs the whole setup (%s)", async (_n, env) => {
    const db = freshDb();
    const { handlers, sleep } = makeDeps(db, { env });
    const s = await handlers.status(req("GET", DB_PASSWORD));
    expect(s.status).toBe(200);
    expect(await s.json()).toMatchObject({ migrated: false, tokenConfigured: false });
    expect((await handlers.migrate(req("POST", DB_PASSWORD))).status).toBe(200);
    expect((await handlers.exercises(req("POST", DB_PASSWORD))).status).toBe(200);
    const login = { email: "owner@example.com", password: PASSWORD };
    expect((await handlers.owner(req("POST", DB_PASSWORD, login))).status).toBe(201);
    // Once a login exists, a valid proof cannot create or replace it.
    expect((await handlers.owner(req("POST", DB_PASSWORD, { ...login, email: "other@example.com" }))).status).toBe(409);
    expect(await db.select({ email: users.email }).from(users)).toEqual([{ email: "owner@example.com" }]);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("a wrong password: 401 with a plain message after 600 ms, no side effects", async () => {
    const db = freshDb();
    const { handlers, sleep, fetchSpy } = makeDeps(db, { env: { DATABASE_URL: dbUrl(DB_PASSWORD) } });
    for (const run of [() => handlers.status(req("GET", "WrongPassw0rd")), ...[handlers.migrate, handlers.exercises, handlers.owner]
      .map((stage) => () => stage(req("POST", "WrongPassw0rd", { email: "a@b.co", password: PASSWORD })))]) {
      const r = await run();
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: "That isn't right. Use your Supabase database password." });
    }
    expect(sleep.mock.calls).toEqual([[600], [600], [600], [600]]);
    expect(await tableExists(db, "users")).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("special characters: percent-encoded in the address, typed plainly", async () => {
    const { handlers } = makeDeps(freshDb(), { env: { DATABASE_URL: dbUrl("P4ss%40%3Aw%2Fo%23rd%25") } });
    expect((await handlers.status(req("GET", "P4ss@:w/o#rd%"))).status).toBe(200);
    expect((await handlers.status(req("GET", "P4ss%40%3Aw%2Fo%23rd%25"))).status).toBe(401);
  });

  it.each([
    ["too weak", dbUrl("abcdefghijk1"), "abcdefghijk1"],
    ["missing", "postgresql://postgres.abc@db.example.com:6543/postgres", ""],
    ["still the placeholder", dbUrl("[YOUR-PASSWORD]"), "[YOUR-PASSWORD]"],
    ["in an unparsable address", "garbage FakePassw0rd123", DB_PASSWORD],
  ])("a database password that is %s is no proof: setup is off without SETUP_TOKEN", async (_n, url, typed) => {
    const db = freshDb();
    const { handlers } = makeDeps(db, { env: { DATABASE_URL: url } });
    expect(await (await handlers.status(req("GET", typed))).json()).toEqual({ disabled: true });
    expect((await handlers.migrate(req("POST", typed))).status).toBe(503);
    expect(await tableExists(db, "users")).toBe(false);
    // SETUP_TOKEN still works, and does not make the weak password a proof.
    const both = makeDeps(db, { env: { SETUP_TOKEN: TOKEN, DATABASE_URL: url } });
    expect((await both.handlers.migrate(req("POST", typed))).status).toBe(401);
    expect((await both.handlers.migrate(req("POST", TOKEN))).status).toBe(200);
  });

  it("both configured: either works, and status contains neither", async () => {
    const { handlers } = makeDeps(freshDb(), { env: { SETUP_TOKEN: TOKEN, DATABASE_URL: dbUrl(DB_PASSWORD) } });
    for (const proof of [TOKEN, DB_PASSWORD, "WrongPassw0rd"]) {
      const text = await (await handlers.status(req("GET", proof))).text();
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(DB_PASSWORD);
      expect(text).not.toContain("abcdefghijklmnop");
      // Whether a token exists is only told after a valid proof.
      expect(JSON.parse(text).tokenConfigured).toBe(proof === "WrongPassw0rd" ? undefined : true);
    }
  });
});

describe("sign-in key is checked before a login is created", () => {
  const strong = "postgresql://postgres.abc:FakePassw0rd123@aws-0-us-east-1.pooler.supabase.com:6543/postgres";
  const weak = "postgresql://postgres.abc:weakweak@aws-0-us-east-1.pooler.supabase.com:6543/postgres";
  const login = { email: "owner@example.com", password: PASSWORD };

  it.each([
    ["an invalid SESSION_SECRET", { SESSION_SECRET: "too-short", DATABASE_URL: strong }],
    ["a weak database password", { DATABASE_URL: weak }],
  ])("%s: status says signInReady false, owner is refused with 503 and nothing is created", async (_n, env) => {
    const db = freshDb();
    const { handlers } = makeDeps(db, { env: { SETUP_TOKEN: TOKEN, ...env } });
    await handlers.migrate(req("POST", TOKEN));
    expect(await (await handlers.status(req("GET", TOKEN))).json()).toMatchObject({ migrated: true, signInReady: false });
    const r = await handlers.owner(req("POST", TOKEN, login));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "Sign-in is not configured. Remove SESSION_SECRET in Vercel, or use a stronger database password (16+ letters and numbers), then redeploy." });
    expect(await db.select().from(users)).toEqual([]);
  });

  it("a valid SESSION_SECRET makes sign-in ready even with a weak database password", async () => {
    const { handlers } = makeDeps(freshDb(), { env: { SETUP_TOKEN: TOKEN, SESSION_SECRET: "s".repeat(40), DATABASE_URL: weak } });
    await handlers.migrate(req("POST", TOKEN));
    expect((await (await handlers.status(req("GET", TOKEN))).json()).signInReady).toBe(true);
    expect((await handlers.owner(req("POST", TOKEN, login))).status).toBe(201);
  });

  it("signInReady is not told without a valid proof", async () => {
    const { handlers } = makeDeps(freshDb());
    expect(await (await handlers.status(req("GET", "nope"))).json()).not.toHaveProperty("signInReady");
  });
});

describe("wrong proofs are limited once a login exists", () => {
  let clock: Date;
  let db: Db;
  let h: ReturnType<typeof makeDeps>;
  const wrong = () => h.handlers.status(req("GET", "wrong-token-wrong-token-wrong"));
  beforeEach(async () => {
    clock = new Date("2026-12-24T10:00:00Z");
    db = freshDb();
    h = makeDeps(db, { now: () => clock });
    await h.handlers.migrate(req("POST", TOKEN));
  });
  const addOwner = () => h.handlers.owner(req("POST", TOKEN, { email: "owner@example.com", password: PASSWORD }));

  it("after 5 wrong proofs every request gets 429 (even the right proof) until 15 minutes pass", async () => {
    expect((await addOwner()).status).toBe(201);
    for (let i = 0; i < 5; i++) expect((await wrong()).status).toBe(401);
    const locked = await wrong();
    expect(locked.status).toBe(429);
    expect((await locked.json()).error).toMatch(/15 minutes/);
    expect((await h.handlers.status(req("GET", TOKEN))).status).toBe(429);
    expect((await h.handlers.migrate(req("POST", TOKEN))).status).toBe(429);
    clock = new Date(clock.getTime() + 15 * 60_000);
    expect((await h.handlers.status(req("GET", TOKEN))).status).toBe(200);
  });

  it("counts under one global key and stores nothing that was typed; right proofs are not counted", async () => {
    await addOwner();
    await wrong();
    await h.handlers.status(req("GET", TOKEN));
    const rows = await db.select().from(loginAttempts);
    expect(rows.map((r) => r.key)).toEqual(["setup:global"]);
  });

  it("before a login exists nothing is counted (only the delay)", async () => {
    for (let i = 0; i < 7; i++) expect((await wrong()).status).toBe(401);
    expect(h.sleep).toHaveBeenCalledTimes(7);
    expect(await db.select().from(loginAttempts)).toEqual([]);
  });

  it("fails open to the delay when login_attempts is missing or the database is down", async () => {
    await addOwner();
    await db.delete(loginAttempts).where(eq(loginAttempts.key, "setup:global"));
    await db.execute(sql`drop table login_attempts`);
    for (let i = 0; i < 6; i++) expect((await wrong()).status).toBe(401);
    expect((await h.handlers.status(req("GET", TOKEN))).status).toBe(200);
    const down = makeDeps(db, { getDb: () => { throw new Error("down"); } });
    expect((await down.handlers.status(req("GET", "wrong"))).status).toBe(401);
    expect(down.sleep).toHaveBeenCalledTimes(1);
  });
});

describe("setup disabled (SETUP_TOKEN unset or too short, no database address)", () => {
  it.each([[undefined], ["too-short-token"]])("SETUP_TOKEN=%s: status says disabled, stages answer 503", async (value) => {
    const db = freshDb();
    const { handlers, fetchSpy } = makeDeps(db, { env: { SETUP_TOKEN: value } });
    const s = await handlers.status(req("GET", TOKEN));
    expect(s.status).toBe(200);
    expect(await s.json()).toEqual({ disabled: true });
    for (const stage of [handlers.migrate, handlers.exercises, handlers.owner] as const) {
      const r = await stage(req("POST", TOKEN, { email: "a@b.co", password: PASSWORD }));
      expect(r.status).toBe(503);
      const { error } = await r.json();
      expect(error).toMatch(/turned off/i);
      expect(error).toMatch(/without the \[ \] brackets/);
      expect(error).toMatch(/letters and numbers only/);
    }
    expect(await tableExists(db, "users")).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("wrong or missing token: 401 after a delay, no side effects", () => {
  it.each([[null], ["wrong-token-wrong-token-wrong"], [TOKEN.toUpperCase()], [TOKEN.slice(0, -1)]])("token %s", async (token) => {
    const db = freshDb();
    const { handlers, sleep, fetchSpy } = makeDeps(db);
    const s = await handlers.status(req("GET", token));
    expect(s.status).toBe(401);
    const body = await s.json();
    expect(Object.keys(body)).toEqual(["error"]);
    expect((await handlers.migrate(req("POST", token))).status).toBe(401);
    expect(await tableExists(db, "users")).toBe(false);
    expect((await handlers.exercises(req("POST", token))).status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await handlers.owner(req("POST", token, { email: "a@b.co", password: PASSWORD }))).status).toBe(401);
    expect(sleep).toHaveBeenCalledTimes(4);
    expect(sleep.mock.calls.every(([ms]) => ms >= 500 && ms <= 1000)).toBe(true);
  });

  it("a wrong token on a migrated database creates no owner", async () => {
    const db = freshDb();
    const { handlers } = makeDeps(db);
    await handlers.migrate(req("POST", TOKEN));
    expect((await handlers.owner(req("POST", "nope-nope-nope-nope-nope-nope", { email: "a@b.co", password: PASSWORD }))).status).toBe(401);
    const [{ n }] = await db.select({ n: count() }).from(users);
    expect(n).toBe(0);
  });
});

describe("setup with the right token", () => {
  let db: Db;
  let h: ReturnType<typeof makeDeps>;
  beforeEach(() => { db = freshDb(); h = makeDeps(db); });

  it("status on an empty database: nothing done yet, host only (no credentials)", async () => {
    const r = await h.handlers.status(req("GET", TOKEN));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toEqual({
      migrated: false, exercises: 0, hasOwner: false, tokenConfigured: true, signInReady: true,
      ownerEmailHint: "owner@example.com", target: { host: "aws-0-us-east-1.pooler.supabase.com" },
    });
    expect(JSON.stringify(body)).not.toMatch(/s3cr3t|postgres\.abc/);
  });

  it("shows the POSTGRES_URL host when DATABASE_URL is not set", async () => {
    const p = makeDeps(db, { env: { SETUP_TOKEN: TOKEN, POSTGRES_URL: "postgres://postgres.abc:s3cr3tPassw0rd@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?supa=base-pooler.x" } });
    expect((await (await p.handlers.status(req("GET", TOKEN))).json()).target).toEqual({ host: "aws-0-eu-west-1.pooler.supabase.com" });
  });

  it("migrate creates the tables and is idempotent", async () => {
    const a = await h.handlers.migrate(req("POST", TOKEN));
    expect(a.status).toBe(200);
    expect(await a.json()).toMatchObject({ ok: true });
    const b = await h.handlers.migrate(req("POST", TOKEN));
    expect(b.status).toBe(200);
    expect(await tableExists(db, "users")).toBe(true);
    expect((await (await h.handlers.status(req("GET", TOKEN))).json()).migrated).toBe(true);
  });

  it("exercises are fetched at the pinned sha, imported, idempotent, and counted", async () => {
    await h.handlers.migrate(req("POST", TOKEN));
    const a = await h.handlers.exercises(req("POST", TOKEN));
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ ok: true, imported: 2, exercises: 2 });
    const b = await h.handlers.exercises(req("POST", TOKEN));
    expect(await b.json()).toEqual({ ok: true, imported: 2, exercises: 2 });
    expect(h.fetchSpy).toHaveBeenCalledWith(`https://raw.githubusercontent.com/yuhonas/free-exercise-db/${SHA}/dist/exercises.json`);
    const rows = await db.select().from(exerciseBank);
    expect(rows.every((r) => r.sourceSha === SHA)).toBe(true);
    expect((await (await h.handlers.status(req("GET", TOKEN))).json()).exercises).toBe(2);
  });

  it("exercises before tables: a plain 'create tables first' error", async () => {
    const r = await h.handlers.exercises(req("POST", TOKEN));
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/create tables first/i);
  });

  it("a failed dataset download is reported plainly", async () => {
    const bad = makeDeps(db, { fetch: async () => ({ ok: false, status: 503, json: async () => null }) });
    await bad.handlers.migrate(req("POST", TOKEN));
    const r = await bad.handlers.exercises(req("POST", TOKEN));
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/download/i);
  });

  it("creates the owner once; the hash verifies; the password is never echoed", async () => {
    await h.handlers.migrate(req("POST", TOKEN));
    const r = await h.handlers.owner(req("POST", TOKEN, { email: "  Owner@Example.com ", password: PASSWORD }));
    expect(r.status).toBe(201);
    const text = await r.text();
    expect(text).not.toContain(PASSWORD);
    expect(JSON.parse(text)).toEqual({ ok: true, email: "owner@example.com" });
    const [u] = await db.select().from(users);
    expect(u.email).toBe("owner@example.com");
    expect(u.passwordHash).not.toContain(PASSWORD);
    expect(await verifyPassword(PASSWORD, u.passwordHash)).toBe(true);
    // ownerContext creates the settings row lazily; setup does not duplicate that.
    expect(await db.select().from(settings)).toEqual([]);

    const again = await h.handlers.owner(req("POST", TOKEN, { email: "other@example.com", password: "another password!" }));
    expect(again.status).toBe(409);
    expect((await again.json()).error).toMatch(/already/i);
    const [{ n }] = await db.select({ n: count() }).from(users);
    expect(n).toBe(1);

    const status = await (await h.handlers.status(req("GET", TOKEN))).json();
    expect(status.hasOwner).toBe(true);
  });

  it.each([
    ["different emails", "a@example.com", "b@example.com"],
    ["the same email", "a@example.com", "a@example.com"],
  ])("two concurrent owner requests with %s: one login, the other gets 409", async (_n, e1, e2) => {
    await h.handlers.migrate(req("POST", TOKEN));
    const [r1, r2] = await Promise.all([
      h.handlers.owner(req("POST", TOKEN, { email: e1, password: PASSWORD })),
      h.handlers.owner(req("POST", TOKEN, { email: e2, password: PASSWORD })),
    ]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
    const [{ n }] = await db.select({ n: count() }).from(users);
    expect(n).toBe(1);
  });

  it("a unique-violation from the database (lost race) is 409 'already complete', not 502", async () => {
    await h.handlers.migrate(req("POST", TOKEN));
    let calls = 0;
    const racing = new Proxy(db, {
      get(target, prop, recv) {
        if (prop !== "execute") return Reflect.get(target, prop, recv);
        return async () => {
          if (++calls === 1) return { rows: [] }; // the "no user yet" check passes
          throw Object.assign(new Error("insert failed"), { cause: { code: "23505" } });
        };
      },
    });
    const r = await makeDeps(racing).handlers.owner(req("POST", TOKEN, { email: "a@example.com", password: PASSWORD }));
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/already complete/i);
  });

  it.each([
    [{ email: "owner@example.com", password: "short" }, /10/],
    [{ email: "owner@example.com", password: "ab".repeat(36) + "c" }, /at most 72 bytes/],
    [{ email: "owner@example.com", password: "\u00e9\u00e8".repeat(19) }, /at most 72 bytes/],
    [{ email: "owner@example.com", password: "\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}" }, /at least 10/],
    [{ email: "not-an-email", password: PASSWORD }, /email/i],
    [{ email: "a@b", password: PASSWORD }, /email/i],
    [{ password: PASSWORD }, /email/i],
    [{ email: "owner@example.com" }, /10/],
  ] as [Record<string, string>, RegExp][])("rejects %o with 400", async (body, message) => {
    await h.handlers.migrate(req("POST", TOKEN));
    const r = await h.handlers.owner(req("POST", TOKEN, body));
    expect(r.status).toBe(400);
    const text = await r.text();
    expect(JSON.parse(text).error).toMatch(message);
    const pw = (body as { password?: string }).password;
    if (pw) expect(text).not.toContain(pw);
    const [{ n }] = await db.select({ n: count() }).from(users);
    expect(n).toBe(0);
  });

  it("a password of exactly 72 bytes is accepted", async () => {
    await h.handlers.migrate(req("POST", TOKEN));
    const r = await h.handlers.owner(req("POST", TOKEN, { email: "owner@example.com", password: "ab".repeat(36) }));
    expect(r.status).toBe(201);
  });

  it("a malformed JSON body is a 400", async () => {
    await h.handlers.migrate(req("POST", TOKEN));
    const r = await h.handlers.owner(new Request("https://app.example/api/setup/owner", {
      method: "POST", headers: { "x-setup-token": TOKEN }, body: "{not json",
    }));
    expect(r.status).toBe(400);
  });

  it("an unreachable database gives a plain hint about the Transaction pooler address", async () => {
    const broken = makeDeps(db, { getDb: () => { throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }); } });
    const r = await broken.handlers.status(req("GET", TOKEN));
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/Transaction pooler/);
  });
});

describe("describeDbError (plain words, never the raw error)", () => {
  it("no double period after our own configuration message", () => {
    expect(describeDbError(new Error("DATABASE_URL (or POSTGRES_URL) is not a valid postgres:// URL (value not shown)."))).not.toMatch(/\.\./);
  });

  it.each([
    [{ code: "28P01" }, /password/i],
    [{ code: "ENOTFOUND" }, /host/i],
    [{ code: "CONNECT_TIMEOUT" }, /Transaction pooler/],
    [{ cause: { code: "28P01" } }, /password/i],
    [new Error("DATABASE_URL is not set (and neither is POSTGRES_URL)"), /DATABASE_URL is not set/],
    [new Error("DATABASE_URL (or POSTGRES_URL) is not a valid postgres:// URL (value not shown)."), /is not a valid postgres/],
    [new Error("postgres://u:hunter2@h/db exploded"), /Transaction pooler/],
  ])("%o", (err, message) => {
    const text = describeDbError(err);
    expect(text).toMatch(message);
    expect(text).not.toMatch(/hunter2/);
  });
});
