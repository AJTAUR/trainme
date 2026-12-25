import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";
import { searchExercises, type ExerciseSummary } from "./exerciseSearch";

export type ExerciseDetail = ExerciseSummary & { secondaryMuscles: string[]; instructions: string[]; category: string | null };

/** One exercise with its muscles and instructions (the list endpoint stays light), or null. */
export async function getExerciseDetail(db: Db, id: string): Promise<ExerciseDetail | null> {
  const [summary] = await searchExercises(db, { ids: [id] });
  if (!summary) return null;
  const [row] = await db.select({
    secondaryMuscles: exerciseBank.secondaryMuscles, instructions: exerciseBank.instructions, category: exerciseBank.category,
  }).from(exerciseBank).where(eq(exerciseBank.id, id));
  return { ...summary, secondaryMuscles: row.secondaryMuscles, instructions: row.instructions, category: row.category };
}
