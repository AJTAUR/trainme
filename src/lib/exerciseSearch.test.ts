import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";
import { searchExercises } from "./exerciseSearch";

let db: Db;
const SHA = "abc";
beforeAll(async () => {
  db = await createTestDb();
  await db.insert(exerciseBank).values([
    { id: "bench", name: "Barbell Bench Press", primaryMuscles: ["chest"], equipment: "barbell", imagePaths: ["bench/0.jpg"], sourceSha: SHA },
    { id: "incline", name: "Incline Dumbbell Press", primaryMuscles: ["chest"], equipment: "dumbbell", imagePaths: [], sourceSha: SHA },
    { id: "curl", name: "Dumbbell Curl", primaryMuscles: ["biceps"], secondaryMuscles: ["chest"], equipment: "dumbbell", imagePaths: ["curl/0.jpg"], mediaUrl: "https://m/x", sourceSha: SHA },
    { id: "plank", name: "Plank", primaryMuscles: ["abdominals"], equipment: null, sourceSha: SHA },
  ]);
});

const names = (r: { name: string }[]) => r.map((x) => x.name);

describe("searchExercises", () => {
  it("orders by name and maps summary shape", async () => {
    const r = await searchExercises(db, {});
    expect(names(r)).toEqual(["Barbell Bench Press", "Dumbbell Curl", "Incline Dumbbell Press", "Plank"]);
    expect(r[0]).toEqual({
      id: "bench", name: "Barbell Bench Press", primaryMuscles: ["chest"], equipment: "barbell",
      imageUrls: ["https://raw.githubusercontent.com/yuhonas/free-exercise-db/abc/exercises/bench/0.jpg"], mediaUrl: null,
    });
    expect(r[1].mediaUrl).toBe("https://m/x");
  });
  it("ids filter returns only those exercises", async () => {
    expect(names(await searchExercises(db, { ids: ["plank", "curl"] }))).toEqual(["Dumbbell Curl", "Plank"]);
    expect(await searchExercises(db, { ids: [] })).toEqual([]);
  });
  it("case-insensitive name search (and escapes wildcards)", async () => {
    expect(names(await searchExercises(db, { q: "DUMBBELL" }))).toEqual(["Dumbbell Curl", "Incline Dumbbell Press"]);
    expect(await searchExercises(db, { q: "%" })).toEqual([]);
  });
  it("muscle filter is exact on primaryMuscles only", async () => {
    expect(names(await searchExercises(db, { muscle: "chest" }))).toEqual(["Barbell Bench Press", "Incline Dumbbell Press"]);
    expect(await searchExercises(db, { muscle: "ches" })).toEqual([]);
  });
  it("equipment filter is exact; filters combine", async () => {
    expect(names(await searchExercises(db, { equipment: "dumbbell" }))).toEqual(["Dumbbell Curl", "Incline Dumbbell Press"]);
    expect(names(await searchExercises(db, { equipment: "dumbbell", muscle: "chest", q: "incline" }))).toEqual(["Incline Dumbbell Press"]);
  });
  it("limit and offset page results; limit capped at 60", async () => {
    expect(names(await searchExercises(db, { limit: 2 }))).toEqual(["Barbell Bench Press", "Dumbbell Curl"]);
    expect(names(await searchExercises(db, { limit: 2, offset: 2 }))).toEqual(["Incline Dumbbell Press", "Plank"]);
    expect((await searchExercises(db, { limit: 1000 })).length).toBe(4);
  });
});
