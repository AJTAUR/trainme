import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { createCustomExercise, exerciseSummary, parseCustomExercise } from "@/lib/customExercise";
import { readJson, route } from "@/lib/http";

export const runtime = "nodejs";

/** Body: { name, muscles?: string[], equipment?: string }. 201 with the new exercise, 200 with the one that already has this name. */
export const POST = route(async (req: Request) => {
  const db = getDb();
  const { created, id } = await createCustomExercise(db, parseCustomExercise(await readJson(req, 16 * 1024)));
  return NextResponse.json(await exerciseSummary(db, id), { status: created ? 201 : 200 });
});
