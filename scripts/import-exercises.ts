import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchExercises, readLockSha } from "../src/lib/exerciseImport";

// One implementation, shared with the /setup page.
export { fetchExercises, importExercises, type SourceExercise } from "../src/lib/exerciseImport";

async function main() {
  const dry = process.argv.includes("--dry");
  if (!dry) {
    const { requireDbTarget } = await import("./dbTarget");
    requireDbTarget(); // refuses the local PGlite driver unless --local; prints the target host
  }
  const sha = readLockSha(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const exercises = await fetchExercises(sha);
  if (dry) {
    console.log(`dry run: fetched ${exercises.length} exercises at ${sha}; no DB writes`);
    return;
  }
  const { closeDb, getDb } = await import("../src/db/client");
  const { importExercises } = await import("../src/lib/exerciseImport");
  try {
    const n = await importExercises(getDb(), exercises, sha);
    console.log(`Imported ${n} exercises at ${sha}`);
  } finally {
    await closeDb();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
