import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../src/db/client";
import { users } from "../src/db/schema";
import { hashPassword } from "../src/lib/auth";
import { requireDbTarget } from "./dbTarget";

const MIN_LEN = 10;

/** Reads a line from the terminal without echoing it. */
function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    let muted = false;
    const out = new Writable({
      write(chunk, _enc, cb) { if (!muted) process.stdout.write(chunk); cb(); },
    });
    const rl = createInterface({ input: process.stdin, output: out, terminal: true });
    rl.question(question, (answer) => { rl.close(); process.stdout.write("\n"); resolve(answer); });
    muted = true;
  });
}

async function main() {
  requireDbTarget(); // refuses the local PGlite driver unless --local; prints the target host
  if (!process.stdin.isTTY) throw new Error("Run this in an interactive terminal (password is prompted, never read from args/env).");
  const email = (process.env.OWNER_EMAIL || "ajinkyadhopaokar@gmail.com").trim().toLowerCase();
  console.log(`Setting password for owner: ${email}`);
  const pw = await promptHidden("New password (min 10 chars): ");
  if (pw.length < MIN_LEN) throw new Error(`Password must be at least ${MIN_LEN} characters.`);
  const again = await promptHidden("Confirm password: ");
  if (pw !== again) throw new Error("Passwords do not match.");

  const db = getDb();
  const passwordHash = await hashPassword(pw);
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) {
    await db.update(users).set({ passwordHash }).where(eq(users.id, existing.id));
    console.log("Updated existing owner password.");
  } else {
    await db.insert(users).values({ email, passwordHash });
    console.log("Created owner user.");
  }
}

main()
  .then(() => closeDb())
  .catch(async (e) => { console.error(e instanceof Error ? e.message : e); await closeDb().catch(() => {}); process.exit(1); });
