// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import { users } from "@/db/schema";
import { setOwnerPassword } from "./ownerAccount";

describe("setOwnerPassword (seed:user / seed:dev-user)", () => {
  it("creates the owner, then updates the same owner's password", async () => {
    const db = await createTestDb();
    expect(await setOwnerPassword(db, "me@example.com", "h1")).toBe("created");
    expect(await setOwnerPassword(db, "me@example.com", "h2")).toBe("updated");
    const rows = await db.select().from(users);
    expect(rows.map((r) => [r.email, r.passwordHash])).toEqual([["me@example.com", "h2"]]);
  });

  it("refuses a second login with a different email, with a clear message", async () => {
    const db = await createTestDb();
    await setOwnerPassword(db, "me@example.com", "h1");
    await expect(setOwnerPassword(db, "other@example.com", "h2")).rejects.toThrow(
      /an owner already exists \(me@example\.com\).*exactly one login.*OWNER_EMAIL=me@example\.com/i,
    );
    expect(await db.select().from(users)).toHaveLength(1);
  });
});
