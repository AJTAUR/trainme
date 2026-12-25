// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";
import { getExerciseDetail } from "./exerciseDetail";

let db: Db;
beforeEach(async () => { db = await createTestDb(); });

describe("getExerciseDetail", () => {
  it("returns muscles, instructions and the summary fields", async () => {
    await db.insert(exerciseBank).values({
      id: "press", name: "Test Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"], equipment: "machine",
      category: "strength", instructions: ["Sit.", "Push."],
    });
    expect(await getExerciseDetail(db, "press")).toMatchObject({
      id: "press", name: "Test Press", primaryMuscles: ["chest"], secondaryMuscles: ["triceps"], instructions: ["Sit.", "Push."], equipment: "machine",
    });
  });
  it("is null for an unknown id", async () => expect(await getExerciseDetail(db, "nope")).toBeNull());
});
