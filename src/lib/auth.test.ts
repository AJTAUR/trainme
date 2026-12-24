// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import {
  checkLoginAllowed, createSessionToken, hashPassword, recordFailedLogin,
  verifyPassword, verifySessionToken,
} from "./auth";

const SECRET = "test-secret-test-secret-test-secret-1234";
process.env.SESSION_SECRET = SECRET;

describe("passwords", () => {
  it("round-trips and rejects a wrong password", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h).not.toContain("correct horse");
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });
});

describe("session tokens", () => {
  it("round-trips the userId", async () => {
    const t = await createSessionToken("u-1");
    expect(await verifySessionToken(t)).toEqual({ userId: "u-1" });
  });
  it("rejects an expired token", async () => {
    const t = await new SignJWT({ userId: "u-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 7200)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(new TextEncoder().encode(SECRET));
    expect(await verifySessionToken(t)).toBeNull();
  });
  it("rejects a tampered token", async () => {
    const t = await createSessionToken("u-1");
    const [h, p, s] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ userId: "u-2", exp: 9999999999 })).toString("base64url");
    expect(await verifySessionToken(`${h}.${forged}.${s}`)).toBeNull();
    expect(await verifySessionToken(`${h}.${p}.${s.slice(0, -2)}xx`)).toBeNull();
    expect(await verifySessionToken("garbage")).toBeNull();
  });
  it("rejects a token signed with another secret", async () => {
    const t = await new SignJWT({ userId: "u-1" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("30d")
      .sign(new TextEncoder().encode("another-secret-another-secret-another-1"));
    expect(await verifySessionToken(t)).toBeNull();
  });
  it("throws if SESSION_SECRET is missing or short", async () => {
    process.env.SESSION_SECRET = "short";
    await expect(createSessionToken("u")).rejects.toThrow(/SESSION_SECRET/);
    delete process.env.SESSION_SECRET;
    await expect(createSessionToken("u")).rejects.toThrow(/SESSION_SECRET/);
    process.env.SESSION_SECRET = SECRET;
  });

  it("rejects the .env.example placeholder and anything still saying replace, or shorter than 40", async () => {
    const example = fs.readFileSync(path.resolve(__dirname, "../../.env.example"), "utf8").match(/^# SESSION_SECRET=(.*)$/m)![1];
    for (const bad of [example, "replace-with-a-long-random-string", "x".repeat(30) + "REPLACE-ME", "a".repeat(39)]) {
      process.env.SESSION_SECRET = bad;
      await expect(createSessionToken("u"), bad).rejects.toThrow(/SESSION_SECRET/);
    }
    process.env.SESSION_SECRET = "a".repeat(40);
    await expect(createSessionToken("u")).resolves.toEqual(expect.any(String));
    process.env.SESSION_SECRET = SECRET;
  });
});

describe("login rate limit", () => {
  let db: Db;
  beforeAll(async () => { db = await createTestDb(); }, 20000);

  it("blocks after 5 failures in 15 minutes and allows again afterwards", async () => {
    const key = "a@b.com|1.2.3.4";
    const t0 = new Date("2026-12-09T10:00:00Z");
    for (let i = 0; i < 4; i++) {
      expect(await checkLoginAllowed(db, key, t0)).toBe(true);
      await recordFailedLogin(db, key, t0);
    }
    expect(await checkLoginAllowed(db, key, t0)).toBe(true); // 4 failures
    await recordFailedLogin(db, key, t0); // 5th failure
    expect(await checkLoginAllowed(db, key, t0)).toBe(false); // 6th attempt blocked
    expect(await checkLoginAllowed(db, key, new Date(t0.getTime() + 14 * 60_000))).toBe(false);
    expect(await checkLoginAllowed(db, key, new Date(t0.getTime() + 15 * 60_000))).toBe(true);
    expect(await checkLoginAllowed(db, "other|1.2.3.4", t0)).toBe(true);
  });
});

describe("no registration", () => {
  it("has no register route or page under src/app", () => {
    const walk = (d: string): string[] =>
      fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    const files = walk(path.resolve(process.cwd(), "src/app"));
    expect(files.filter((f) => /regist|signup|sign-up/i.test(f))).toEqual([]);
  });
});
