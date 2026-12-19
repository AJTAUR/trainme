/**
 * The exercise library import, shared by `npm run import:exercises` (scripts/import-exercises.ts)
 * and the one-time /setup page (src/lib/setup). One implementation for both.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";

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

export type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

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

/** The dataset URL at a pinned commit (raw.githubusercontent serves immutable SHA paths). */
export function exercisesUrl(sha: string): string {
  return `https://raw.githubusercontent.com/yuhonas/free-exercise-db/${sha}/dist/exercises.json`;
}

/** Fetches dist/exercises.json at the commit pinned in exercise-db.lock.json. */
export async function fetchExercises(sha: string, fetchImpl: FetchLike = fetch): Promise<SourceExercise[]> {
  const url = exercisesUrl(sha);
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Fetch ${url} failed: ${res.status}`);
  const data: unknown = await res.json();
  if (!Array.isArray(data)) throw new Error("exercises.json is not an array");
  return data as SourceExercise[];
}

/** The pinned dataset commit from exercise-db.lock.json (project root). */
export function readLockSha(root: string = process.cwd()): string {
  const lock = JSON.parse(readFileSync(path.join(root, "exercise-db.lock.json"), "utf8")) as { sha?: unknown };
  if (typeof lock.sha !== "string" || !/^[0-9a-f]{40}$/.test(lock.sha)) {
    throw new Error("exercise-db.lock.json sha must be a 40-hex commit");
  }
  return lock.sha;
}
