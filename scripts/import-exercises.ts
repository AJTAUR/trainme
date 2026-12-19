import { sql } from "drizzle-orm";
import type { Db } from "../src/db/client";
import { exerciseBank } from "../src/db/schema";

export type SourceExercise = {
  id: string;
  name: string;
  category?: string | null;
  equipment?: string | null;
  primaryMuscles?: string[];
  secondaryMuscles?: string[];
  instructions?: string[];
  images?: string[];
};

const CHUNK = 100;

/** Upserts every exercise by id (media_url is owner-managed and never overwritten). Returns count. */
export async function importExercises(db: Db, exercises: SourceExercise[], sha: string): Promise<number> {
  const rows = exercises.map((e) => ({
    id: e.id,
    name: e.name,
    category: e.category ?? null,
    equipment: e.equipment ?? null,
    primaryMuscles: e.primaryMuscles ?? [],
    secondaryMuscles: e.secondaryMuscles ?? [],
    instructions: e.instructions ?? [],
    imagePaths: e.images ?? [],
    sourceSha: sha,
  }));
  for (let i = 0; i < rows.length; i += CHUNK) {
    await db
      .insert(exerciseBank)
      .values(rows.slice(i, i + CHUNK))
      .onConflictDoUpdate({
        target: exerciseBank.id,
        set: {
          name: sql`excluded.name`,
          category: sql`excluded.category`,
          equipment: sql`excluded.equipment`,
          primaryMuscles: sql`excluded.primary_muscles`,
          secondaryMuscles: sql`excluded.secondary_muscles`,
          instructions: sql`excluded.instructions`,
          imagePaths: sql`excluded.image_paths`,
          sourceSha: sql`excluded.source_sha`,
        },
      });
  }
  return rows.length;
}

/** Fetches dist/exercises.json at the commit pinned in exercise-db.lock.json (raw.githubusercontent serves immutable SHA paths). */
export async function fetchExercises(sha: string): Promise<SourceExercise[]> {
  const url = `https://raw.githubusercontent.com/yuhonas/free-exercise-db/${sha}/dist/exercises.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch ${url} failed: ${res.status}`);
  const data: unknown = await res.json();
  if (!Array.isArray(data)) throw new Error("exercises.json is not an array");
  return data as SourceExercise[];
}

async function main() {
  const dry = process.argv.includes("--dry");
  if (!dry) {
    const { requireDbTarget } = await import("./dbTarget");
    requireDbTarget(); // refuses the local PGlite driver unless --local; prints the target host
  }
  const { readFileSync } = await import("node:fs");
  const lock = JSON.parse(readFileSync(new URL("../exercise-db.lock.json", import.meta.url), "utf8")) as { sha: string };
  if (!/^[0-9a-f]{40}$/.test(lock.sha)) throw new Error("exercise-db.lock.json sha must be a 40-hex commit");
  const exercises = await fetchExercises(lock.sha);
  if (dry) {
    console.log(`dry run: fetched ${exercises.length} exercises at ${lock.sha}; no DB writes`);
    return;
  }
  const { closeDb, getDb } = await import("../src/db/client");
  try {
    const n = await importExercises(getDb(), exercises, lock.sha);
    console.log(`Imported ${n} exercises at ${lock.sha}`);
  } finally {
    await closeDb();
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
