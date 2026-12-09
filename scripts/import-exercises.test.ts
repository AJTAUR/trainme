import { describe, expect, it } from "vitest";
import { createTestDb } from "../src/db/testDb";
import { exerciseBank } from "../src/db/schema";
import { importExercises, type SourceExercise } from "./import-exercises";

const fixture: SourceExercise[] = [
  { id: "A_Curl", name: "A Curl", category: "strength", equipment: "dumbbell", primaryMuscles: ["biceps"], secondaryMuscles: ["forearms"], instructions: ["Curl."], images: ["A_Curl/0.jpg", "A_Curl/1.jpg"] },
  { id: "B_Squat", name: "B Squat", category: "strength", equipment: "barbell", primaryMuscles: ["quadriceps"], secondaryMuscles: [], instructions: ["Squat."], images: ["B_Squat/0.jpg"] },
  { id: "C_Plank", name: "C Plank", category: "stretching", equipment: null, primaryMuscles: ["abdominals"], secondaryMuscles: [], instructions: [], images: [] },
];

describe("importExercises", () => {
  it("inserts every exercise with sourceSha set", async () => {
    const db = await createTestDb();
    expect(await importExercises(db, fixture, "sha1")).toBe(3);
    const rows = await db.select().from(exerciseBank);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.sourceSha === "sha1")).toBe(true);
    const a = rows.find((r) => r.id === "A_Curl")!;
    expect(a.imagePaths).toEqual(["A_Curl/0.jpg", "A_Curl/1.jpg"]);
    expect(a.primaryMuscles).toEqual(["biceps"]);
    expect(rows.find((r) => r.id === "C_Plank")!.equipment).toBeNull();
  });

  it("is idempotent: re-running does not duplicate, updates sha and data, keeps media_url", async () => {
    const db = await createTestDb();
    await importExercises(db, fixture, "sha1");
    await db.update(exerciseBank).set({ mediaUrl: "https://x/y.mp4" });
    await importExercises(db, [{ ...fixture[0], name: "A Curl v2" }, ...fixture.slice(1)], "sha2");
    const rows = await db.select().from(exerciseBank);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.sourceSha === "sha2")).toBe(true);
    expect(rows.find((r) => r.id === "A_Curl")!.name).toBe("A Curl v2");
    expect(rows.every((r) => r.mediaUrl === "https://x/y.mp4")).toBe(true);
  });
});
