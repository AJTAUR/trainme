import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";
import { CUSTOM_PREFIX } from "./exerciseMatch";
import { searchExercises, type ExerciseSummary } from "./exerciseSearch";
import { RequestError, hasNul } from "./http";

/** Exercises the owner made: rows in exercise_bank with a custom_ id, which library imports never touch. */
export type CustomExerciseInput = { name: string; muscles?: string[]; equipment?: string | null };

export const MAX_EXERCISE_NAME = 100;

export const cleanExerciseName = (name: string) => name.trim().replace(/\s+/g, " ");

const word = (v: unknown, what: string): string => {
  const text = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!text || text.length > 40 || hasNul(text)) throw new RequestError(`${what} must be text of at most 40 characters`);
  return text;
};

export function parseCustomExercise(body: unknown): CustomExerciseInput {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const name = typeof b.name === "string" ? cleanExerciseName(b.name) : "";
  if (!name) throw new RequestError("Name is required");
  if (name.length > MAX_EXERCISE_NAME) throw new RequestError("Name is too long");
  if (hasNul(name)) throw new RequestError("Name has a character that cannot be saved");
  if (b.muscles != null && (!Array.isArray(b.muscles) || b.muscles.length > 10)) throw new RequestError("muscles must be a list of at most 10");
  return {
    name,
    muscles: [...new Set(((b.muscles as unknown[] | null | undefined) ?? []).map((m) => word(m, "Each muscle")))],
    equipment: b.equipment == null ? null : word(b.equipment, "equipment"),
  };
}

/** The id without a collision suffix. */
export function customExerciseId(name: string): string {
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return CUSTOM_PREFIX + (slug || crypto.randomUUID().slice(0, 8));
}

/** Creates the exercise, or returns the custom one that already has this name (any letter case). */
export async function createCustomExercise(db: Db, input: CustomExerciseInput): Promise<{ created: boolean; id: string }> {
  const base = customExerciseId(input.name);
  for (let n = 1; ; n++) {
    // Looked up again after every conflict: the id may have been taken by the same name, saved meanwhile.
    const [existing] = await db.select({ id: exerciseBank.id }).from(exerciseBank)
      .where(sql`lower(${exerciseBank.name}) = lower(${input.name}) and starts_with(${exerciseBank.id}, ${CUSTOM_PREFIX})`).limit(1);
    if (existing) return { created: false, id: existing.id };
    const id = n === 1 ? base : `${base}-${n}`;
    const inserted = await db.insert(exerciseBank)
      .values({ id, name: input.name, primaryMuscles: input.muscles ?? [], equipment: input.equipment ?? null })
      .onConflictDoNothing().returning({ id: exerciseBank.id });
    if (inserted.length) return { created: true, id };
  }
}

export async function exerciseSummary(db: Db, id: string): Promise<ExerciseSummary> {
  return (await searchExercises(db, { ids: [id] }))[0];
}
