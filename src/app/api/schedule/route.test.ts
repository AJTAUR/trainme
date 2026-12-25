// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { settings, users, workoutTemplates } from "@/db/schema";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { GET, POST, PUT } from "./route";
import { DELETE } from "./override/route";

const post = (body: unknown, qs = "") =>
  new Request(`http://x/api/schedule${qs}`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const today = () => new Date().toISOString().slice(0, 10);
const addDay = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeEach(async () => {
  db = await createTestDb();
  const [u] = await db.insert(users).values({ email: "o@x.com", passwordHash: "x" }).returning();
  await db.insert(settings).values({ userId: u.id, timezone: "UTC" });
});

describe("/api/schedule", () => {
  it("posting a past override -> 400 with the reason", async () => {
    const res = await POST(post({ override: { date: addDay(-3), scheduled: true } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Past days/);
  });

  it("posting weekdays creates a version effective today; GET returns it; client-sent dates are ignored", async () => {
    const res = await POST(post({ weekdays: [1, 3], effectiveFrom: "2020-01-01", today: "2020-01-01" }));
    expect(res.status).toBe(200);
    const s = await (await GET(new Request("http://x/api/schedule"))).json();
    expect(s.versions).toEqual([{ effectiveFrom: today(), weekdays: [1, 3] }]);
    expect(s.today).toBe(today());
  });

  it("future override upsert then DELETE; past delete -> 400", async () => {
    const d = addDay(2);
    expect((await POST(post({ override: { date: d, scheduled: true } }))).status).toBe(200);
    const del = await DELETE(new Request(`http://x/api/schedule/override?date=${d}`, { method: "DELETE" }));
    expect((await del.json()).overrides).toEqual([]);
    const bad = await DELETE(new Request(`http://x/api/schedule/override?date=${addDay(-1)}`, { method: "DELETE" }));
    expect(bad.status).toBe(400);
  });

  it("rejects an empty body and bad weekdays", async () => {
    expect((await POST(post({}))).status).toBe(400);
    expect((await POST(post({ weekdays: [] }))).status).toBe(400);
  });

  it("rejects bodies with more than one of weekdays/override/move", async () => {
    const res = await POST(post({ weekdays: [1], override: { date: addDay(2), scheduled: true } }));
    expect(res.status).toBe(400);
    expect((await POST(post({ weekdays: [1], move: { from: today(), to: addDay(1) } }))).status).toBe(400);
  });

  it("move: one request adds the target and removes today", async () => {
    await POST(post({ weekdays: [0, 1, 2, 3, 4, 5, 6] }));
    const res = await POST(post({ move: { from: today(), to: addDay(1) } }));
    expect(res.status).toBe(400); // tomorrow already scheduled
    await POST(post({ override: { date: addDay(1), scheduled: false } }));
    const ok = await POST(post({ move: { from: today(), to: addDay(1) } }));
    expect(ok.status).toBe(200);
    const o = (await ok.json()).overrides;
    expect(o).toEqual(expect.arrayContaining([{ date: today(), scheduled: false }, { date: addDay(1), scheduled: true }]));
  });

  it("PUT assigns workouts to weekdays (Sunday = Test Upper)", async () => {
    const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await db.insert(workoutTemplates).values({ id, name: "Test Upper" });
    const res = await PUT(post({ assignments: { 0: id } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ assignments: { 0: id }, versions: [{ effectiveFrom: today(), weekdays: [0], assignments: { 0: id } }] });
    expect((await PUT(post({ assignments: { 9: id } }))).status).toBe(400);
    expect((await PUT(post({ weekdays: [1] }))).status).toBe(400);
    expect((await PUT(post("nope"))).status).toBe(400);
  });
});
