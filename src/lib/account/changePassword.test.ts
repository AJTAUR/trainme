// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { loginAttempts, users } from "@/db/schema";
import { createTestDb } from "@/db/testDb";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { changePassword } from "./changePassword";

const OLD = "fake-old-password-1";
const NEW = "fake-new-password-2";
const TOO_LONG = "Use a shorter password (at most 72 bytes; emoji and accented letters count as more).";
const T0 = new Date("2026-12-25T10:00:00Z");
let db: Db;
let userId: string;
const hash = async () => (await db.select().from(users).where(eq(users.id, userId)))[0].passwordHash;
const change = (currentPassword: unknown, newPassword: unknown, now = T0) =>
  changePassword(db, userId, { currentPassword, newPassword }, now);

beforeEach(async () => {
  db = await createTestDb();
  const [u] = await db.insert(users).values({ email: "example.owner@example.com", passwordHash: await hashPassword(OLD) }).returning();
  userId = u.id;
}, 20_000);

describe("changePassword", () => {
  it("replaces the password: the old one stops working, the new one works", async () => {
    const r = await change(OLD, NEW);
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(await verifyPassword(OLD, await hash())).toBe(false);
    expect(await verifyPassword(NEW, await hash())).toBe(true);
    expect(await db.select().from(loginAttempts)).toEqual([]); // a success is not counted
  });

  it("a wrong current password is 401, counted for this user, and changes nothing", async () => {
    const before = await hash();
    const r = await change("fake-wrong-password", NEW);
    expect(r).toEqual({ status: 401, body: { error: "Your current password is wrong." } });
    expect(await hash()).toBe(before);
    expect((await db.select().from(loginAttempts)).map((a) => a.key)).toEqual([`pw:${userId}`]);
  });

  it("after 5 wrong attempts even the right password gets 429 until 15 minutes pass", async () => {
    for (let i = 0; i < 5; i++) expect((await change("fake-wrong-password", NEW)).status).toBe(401);
    const locked = await change(OLD, NEW);
    expect(locked.status).toBe(429);
    expect(locked.body).toEqual({ error: "Too many wrong attempts. Wait 15 minutes, then try again." });
    expect(await verifyPassword(OLD, await hash())).toBe(true);
    expect((await change(OLD, NEW, new Date(T0.getTime() + 15 * 60_000))).status).toBe(200);
  }, 20_000);

  it.each([
    ["too short", "short-9ch", "Use at least 10 characters."],
    ["not a string", 1234567890123, "Use at least 10 characters."],
    ["missing", undefined, "Use at least 10 characters."],
    ["73 bytes", "ab".repeat(36) + "c", TOO_LONG],
    ["multibyte over 72 bytes", "\u00e9\u00e8".repeat(19), TOO_LONG],
    ["5 emoji (too few code points)", "\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}", "Use at least 10 characters."],
    ["one repeated character", "a".repeat(12), "Do not use one repeated character."],
    ["one repeated emoji", "\u{1F600}".repeat(12), "Do not use one repeated character."],
    ["the email name", "Example.Owner", "Do not use your email name as the password."],
    ["the current password", OLD, "Choose a different password from your current one."],
  ])("new password %s: 400, nothing changes, not counted as a wrong attempt", async (_n, value, error) => {
    expect(await change(OLD, value)).toEqual({ status: 400, body: { error } });
    expect(await verifyPassword(OLD, await hash())).toBe(true);
    expect(await db.select().from(loginAttempts)).toEqual([]);
  });

  it("accepts exactly 72 bytes as the new password", async () => {
    expect(await change(OLD, "ab".repeat(36))).toEqual({ status: 200, body: { ok: true } });
  });

  it("never caps the CURRENT password: an existing 100-character password still works as current", async () => {
    const legacy = "fake-legacy-".repeat(9);
    await db.update(users).set({ passwordHash: await hashPassword(legacy) }).where(eq(users.id, userId));
    expect(await change(legacy, NEW)).toEqual({ status: 200, body: { ok: true } });
  });

  it("refuses a new password that is just the first 72 bytes of a longer current one (bcrypt would treat it as the same)", async () => {
    const long = "fake-long-".repeat(8);
    await db.update(users).set({ passwordHash: await hashPassword(long) }).where(eq(users.id, userId));
    expect(await change(long, long.slice(0, 72))).toMatchObject({ status: 400, body: { error: expect.stringMatching(/different password/) } });
  });

  it.each([[null], ["text"], [{ newPassword: NEW }], [{ currentPassword: "", newPassword: NEW }], [{ currentPassword: 5, newPassword: NEW }]])(
    "without a current password (%j): 400", async (input) => {
      expect(await changePassword(db, userId, input, T0)).toEqual({ status: 400, body: { error: "Enter your current password." } });
    },
  );

  it("a session for a user that does not exist touches nobody else", async () => {
    const before = await hash();
    const r = await changePassword(db, "00000000-0000-4000-8000-000000000000", { currentPassword: OLD, newPassword: NEW }, T0);
    expect(r).toEqual({ status: 401, body: { error: "Sign in again, then change your password." } });
    expect(await hash()).toBe(before);
  });
});
