import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";

/**
 * Sets the owner's password (seed:user, seed:dev-user): updates the login with this email, or
 * creates it when there is no login yet. The app supports exactly one login (users_single_owner
 * index), so a different email while an owner exists is refused with a clear message.
 */
export async function setOwnerPassword(db: Db, email: string, passwordHash: string): Promise<"created" | "updated"> {
  const [existing] = await db.select({ id: users.id, email: users.email }).from(users).limit(1);
  if (existing && existing.email !== email) {
    throw new Error(
      `An owner already exists (${existing.email}). TrainMe supports exactly one login. ` +
      `To change its password run the command again with OWNER_EMAIL=${existing.email}.`,
    );
  }
  if (existing) {
    await db.update(users).set({ passwordHash }).where(eq(users.id, existing.id));
    return "updated";
  }
  await db.insert(users).values({ email, passwordHash });
  return "created";
}
