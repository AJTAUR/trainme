import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { closeDb, getDb } from "../src/db/client";
import { setOwnerPassword } from "../src/lib/ownerAccount";
import { hashPassword } from "../src/lib/auth";
import { newPasswordProblem } from "../src/lib/account/passwordRules";
import { requireDbTarget } from "./dbTarget";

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
  const pw = await promptHidden("New password (at least 10 characters, at most 72 bytes): ");
  const problem = newPasswordProblem(pw);
  if (problem) throw new Error(problem);
  const again = await promptHidden("Confirm password: ");
  if (pw !== again) throw new Error("Passwords do not match.");

  const db = getDb();
  const passwordHash = await hashPassword(pw);
  const result = await setOwnerPassword(db, email, passwordHash);
  console.log(result === "updated" ? "Updated existing owner password." : "Created owner user.");
}

main()
  .then(() => closeDb())
  .catch(async (e) => { console.error(e instanceof Error ? e.message : e); await closeDb().catch(() => {}); process.exit(1); });
