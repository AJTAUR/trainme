// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank, scheduleVersions } from "@/db/schema";
import { createTemplate } from "@/lib/templates";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { GET } from "./route";
import { GET as UPCOMING } from "./upcoming/route";

const get = (qs = "") => new Request(`http://x/api/workouts${qs}`);
beforeEach(async () => {
  db = await createTestDb();
  await db.insert(exerciseBank).values({ id: "raise", name: "Test Raise" });
  for (const kind of ["main", "extra"]) {
    await createTemplate(db, { name: `Test ${kind}`, kind, sections: [{ name: "A", items: [{ exerciseId: "raise", sets: [{ reps: 10 }] }] }] });
  }
});

it("filters by kind; an unknown kind is a 400", async () => {
  expect(await (await GET(get())).json()).toHaveLength(2);
  expect(await (await GET(get("?kind=extra"))).json()).toMatchObject([{ name: "Test extra", kind: "extra", minutes: 5, exerciseCount: 1 }]);
  expect((await GET(get("?kind=nope"))).status).toBe(400);
});

it("upcoming covers `days` days from today (default 14); out of range is a 400", async () => {
  await db.insert(scheduleVersions).values({ effectiveFrom: "2026-01-01", weekdays: [0, 1, 2, 3, 4, 5, 6] });
  const days = async (qs: string) => (await (await UPCOMING(get(qs))).json()).days.length;
  expect([await days(""), await days("?days=3")]).toEqual([14, 3]);
  for (const bad of ["0", "61", "x", "1.5"]) expect((await UPCOMING(get(`?days=${bad}`))).status, bad).toBe(400);
});
