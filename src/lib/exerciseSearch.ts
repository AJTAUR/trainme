import { and, asc, eq, ilike, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";
import lock from "../../exercise-db.lock.json";
import { imageUrls } from "./exerciseMedia";

export type ExerciseSummary = {
  id: string;
  name: string;
  primaryMuscles: string[];
  equipment: string | null;
  imageUrls: string[];
  mediaUrl: string | null;
};

export type ExerciseQuery = { q?: string; muscle?: string; equipment?: string; limit?: number; offset?: number; ids?: string[] };

export const MAX_LIMIT = 60;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

export async function searchExercises(db: Db, query: ExerciseQuery): Promise<ExerciseSummary[]> {
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? MAX_LIMIT) || MAX_LIMIT, 1), MAX_LIMIT);
  const offset = Math.max(Math.trunc(query.offset ?? 0) || 0, 0);
  const q = query.q?.trim();
  if (query.ids && query.ids.length === 0) return [];
  const conds = [
    query.ids ? inArray(exerciseBank.id, query.ids) : undefined,
    q ? ilike(exerciseBank.name, `%${escapeLike(q)}%`) : undefined,
    query.muscle ? sql`${query.muscle} = ANY(${exerciseBank.primaryMuscles})` : undefined,
    query.equipment ? eq(exerciseBank.equipment, query.equipment) : undefined,
  ];
  const rows = await db
    .select()
    .from(exerciseBank)
    .where(and(...conds))
    .orderBy(asc(exerciseBank.name), asc(exerciseBank.id))
    .limit(limit)
    .offset(offset);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    primaryMuscles: r.primaryMuscles,
    equipment: r.equipment,
    imageUrls: imageUrls(r.imagePaths, r.sourceSha ?? lock.sha),
    mediaUrl: r.mediaUrl,
  }));
}
