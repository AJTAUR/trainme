// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { POST } from "./route";

const post = (body: unknown) => POST(new Request("http://x/api/exercises/custom", { method: "POST", body: JSON.stringify(body) }));
beforeEach(async () => { db = await createTestDb(); });

it("creates a custom_ exercise that the library can show", async () => {
  const res = await post({ name: "  Test  Sled Push ", muscles: ["Quadriceps", "glutes"], equipment: "Machine" });
  expect(res.status).toBe(201);
  expect(await res.json()).toEqual({
    id: "custom_test-sled-push", name: "Test Sled Push", primaryMuscles: ["quadriceps", "glutes"], equipment: "machine", imageUrls: [], mediaUrl: null,
  });
});

it("the same name again returns the existing exercise (200); another name with the same slug gets its own id", async () => {
  await post({ name: "Test Hang" });
  const again = await post({ name: "test hang", muscles: ["lats"] });
  expect([again.status, (await again.json()).primaryMuscles]).toEqual([200, []]);
  expect((await (await post({ name: "Test Hang!" })).json()).id).toBe("custom_test-hang-2");
  expect(await db.select().from(exerciseBank)).toHaveLength(2);
});

it("a name without latin letters still works", async () => {
  expect((await (await post({ name: "スクワット" })).json()).id).toMatch(/^custom_[a-z0-9-]+$/);
});

it.each([{}, { name: " " }, { name: 5 }, { name: "x".repeat(101) }, { name: "A", muscles: "x" }, { name: "A", muscles: Array(11).fill("x") },
  { name: "A", muscles: [""] }, { name: "A", equipment: 4 }, { name: "A\u0000" }, { name: "A", muscles: ["\u0000b"] }, { name: "A", equipment: "a\u0000b" }, { name: "A", equipment: "x".repeat(41) }])("rejects %j", async (body) => {
  expect((await post(body)).status).toBe(400);
});

it("the same new name twice at once makes one exercise", async () => {
  const both = await Promise.all([post({ name: "Test Hang" }), post({ name: "test hang" })]);
  const ids = await Promise.all(both.map(async (r) => (await r.json()).id));
  expect(ids).toEqual(["custom_test-hang", "custom_test-hang"]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(await db.select().from(exerciseBank)).toHaveLength(1);
});
