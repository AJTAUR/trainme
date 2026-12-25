// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank } from "@/db/schema";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { GET, POST } from "./route";
import { DELETE, GET as GET_ONE, PUT } from "./[id]/route";

const json = (body: unknown) =>
  new Request("http://x/api/templates", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const item = { exerciseId: "squat", trackingType: "weighted_reps", sets: 3, reps: 5, weight: 100, unit: "lb" };

beforeEach(async () => {
  db = await createTestDb();
  await db.insert(exerciseBank).values({ id: "squat", name: "Squat" });
});

describe("templates routes", () => {
  it("POST then GET returns the template", async () => {
    const res = await POST(json({ name: "Day A", items: [item] }));
    expect(res.status).toBe(201);
    const created = await res.json();
    const list = await (await GET()).json();
    expect(list).toEqual([created]);
    expect(created).toMatchObject({ name: "Day A", items: [item], kind: "main", equipment: [], estimatedMinutes: 5 });
    const one = await GET_ONE(json({}), { params: Promise.resolve({ id: created.id }) });
    expect(await one.json()).toEqual(created);
  });

  it("POST rejects invalid payload with 400 and message", async () => {
    const res = await POST(json({ name: "Day A", items: [{ ...item, sets: 0 }] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/sets/);
  });

  it("a body over the size limit is 413, invalid JSON is 400", async () => {
    expect((await POST(json({ name: "x", items: [], notes: "x".repeat(300_000) }))).status).toBe(413);
    expect((await POST(new Request("http://x", { method: "POST", body: "{nope" }))).status).toBe(400);
  });

  it("PUT and DELETE work with Promise params; unknown id is 404", async () => {
    const { id } = await (await POST(json({ name: "Day A", items: [item] }))).json();
    const put = await PUT(json({ name: "B", items: [] }), { params: Promise.resolve({ id }) });
    expect(put.status).toBe(200);
    const del = await DELETE(json({}), { params: Promise.resolve({ id }) });
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ ok: true, removedFromPlan: [] });
    expect((await DELETE(json({}), { params: Promise.resolve({ id }) })).status).toBe(404);
    expect((await PUT(json({ name: "B", items: [] }), { params: Promise.resolve({ id: "nope" }) })).status).toBe(400);
    const missing = "00000000-0000-4000-8000-000000000000";
    expect((await DELETE(json({}), { params: Promise.resolve({ id: missing }) })).status).toBe(404);
    expect((await GET_ONE(json({}), { params: Promise.resolve({ id: missing }) })).status).toBe(404);
  });
});
