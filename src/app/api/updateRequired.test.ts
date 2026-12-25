// @vitest-environment node
// New code on a database that has not had migration 0006 yet: nothing crashes, and what works keeps working.
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createOldTestDb, migrateTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { GET as exercises } from "./exercises/route";
import { POST as customExercise } from "./exercises/custom/route";
import { GET as exportData } from "./export/route";
import { GET as lastSets } from "./history/last-sets/route";
import { DELETE as removeOverride } from "./schedule/override/route";
import { GET as schedule, POST as postSchedule, PUT as putSchedule } from "./schedule/route";
import { GET as calendar } from "./sessions/calendar/route";
import { GET as listSessions } from "./sessions/route";
import { GET as settings, PUT as putSettings } from "./settings/route";
import { GET as streak } from "./streak/route";
import { POST as sync } from "./sync/route";
import { DELETE as deleteTemplate, GET as getTemplate, PUT as putTemplate } from "./templates/[id]/route";
import { POST as importTemplates } from "./templates/import/route";
import { GET as templates, POST as postTemplate } from "./templates/route";
import { GET as workouts } from "./workouts/route";
import { GET as upcoming } from "./workouts/upcoming/route";

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const S = "11111111-1111-4111-8111-111111111111";
const U = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DAY = 86_400_000;
const day = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const get = (qs = "") => new Request(`http://x/api${qs}`);
const send = (body: unknown) => new Request("http://x/api", { method: "POST", body: JSON.stringify(body) });
const ctx = { params: Promise.resolve({ id: T }) };
const flat = { name: "Day", items: [{ exerciseId: "row", trackingType: "weighted_reps", sets: 1, reps: 5, unit: "lb" }] };

const needNewColumns: [string, () => Promise<Response>][] = [
  ["GET templates", () => templates()],
  ["POST templates", () => postTemplate(send(flat))],
  ["GET template", () => getTemplate(get(), ctx)],
  ["PUT template", () => putTemplate(send(flat), ctx)],
  ["DELETE template", () => deleteTemplate(get(), ctx)],
  ["GET schedule", () => schedule(get())],
  ["POST schedule weekdays", () => postSchedule(send({ weekdays: [1] }))],
  ["PUT schedule", () => putSchedule(send({ assignments: { 1: T } }))],
  ["DELETE schedule override", () => removeOverride(get(`?date=${day(3)}`))],
  ["GET workouts", () => workouts(get())],
  ["GET upcoming", () => upcoming(get())],
  ["GET export", () => exportData()],
  ["PUT settings goal", () => putSettings(send({ goal: "Stretch more" }))],
  ["PUT settings units", () => putSettings(send({ units: "kg" }))],
  ["POST import", () => importTemplates(send({ workouts: [{ name: "W", sections: [{ name: "A", items: [{ exercise: "Row", sets: [{ reps: 5 }] }] }] }] }))],
];

beforeAll(async () => {
  db = await createOldTestDb();
  for (const q of [
    `insert into users (id, email, password_hash) values ('${U}', 'o@example.com', 'x')`,
    `insert into settings (user_id, units, timezone, rest_default_sec) values ('${U}', 'lb', 'UTC', 90)`,
    `insert into exercise_bank (id, name) values ('row', 'Row')`,
    `insert into workout_templates (id, name) values ('${T}', 'Old day')`,
    `insert into workout_template_items (template_id, exercise_id, position, target_reps, target_weight) values ('${T}', 'row', 0, 5, 100)`,
    `insert into schedule_versions (effective_from, weekdays) values ('${day(-10)}', '{0,1,2,3,4,5,6}')`,
    `insert into schedule_overrides (date, scheduled) values ('${day(-3)}', false)`,
    `insert into sessions (id, status, started_at, timezone) values ('${S}', 'completed', '${day(-1)}T12:00:00Z', 'UTC')`,
  ]) await db.execute(sql.raw(q));
}, 20_000);

const STREAK = { current: 1, longest: 1, total: 1, daysSinceLastMiss: 2, bonus: 0 };

describe("before the update", () => {
  it.each(needNewColumns)("%s answers 409 update_required", async (_n, call) => {
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "update_required" });
  });

  it("nothing was changed by those requests", async () => {
    const count = async (q: string) => ((await db.execute(sql.raw(q))) as unknown as { rows: { n: number }[] }).rows[0].n;
    expect(await count("select count(*)::int n from workout_templates")).toBe(1);
    expect(await count("select count(*)::int n from schedule_versions")).toBe(1);
    expect(await count("select count(*)::int n from exercise_bank")).toBe(1);
    expect(await count("select count(*)::int n from settings where units = 'lb'")).toBe(1);
  });

  it("the streak is the same as ever", async () => expect(await (await streak(get())).json()).toEqual(STREAK));

  it("settings can be read and the old ones changed", async () => {
    expect(await (await settings(get())).json()).toMatchObject({ units: "lb", restDefaultSec: 90, goal: null });
    expect((await putSettings(send({ restDefaultSec: 80 }))).status).toBe(200);
  });

  it("a finished workout still uploads; history and the library still open", async () => {
    const at = `${day(-2)}T10:00:00.000Z`;
    const id = "22222222-2222-4222-8222-222222222222";
    const batch = { sessions: [{ id, status: "abandoned", startedAt: at, endedAt: at, pausedMs: 0, timezone: "UTC", updatedAt: at }] };
    expect((await sync(send(batch))).status).toBe(204);
    for (const res of [await listSessions(get()), await calendar(get(`?month=${day(0).slice(0, 7)}`)), await exercises(get()), await lastSets(get("?exerciseId=row"))]) {
      expect(res.status).toBe(200);
    }
    expect((await customExercise(send({ name: "Test Hang" }))).status).toBe(201);
  });
});

describe("after the update", () => {
  beforeAll(() => migrateTestDb(db));
  it("the same data opens and the streak is identical", async () => {
    expect(await (await streak(get())).json()).toEqual(STREAK);
    expect(await (await templates()).json()).toMatchObject([{ id: T, name: "Old day", kind: "main", items: [{ exerciseId: "row", sets: 3, reps: 5, weight: 100 }] }]);
    expect((await schedule(get())).status).toBe(200);
    expect((await (await workouts(get())).json())).toHaveLength(1);
    expect((await exportData()).status).toBe(200);
  });
});
