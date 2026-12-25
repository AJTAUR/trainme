// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank, sessionExercises, sessionSets, sessions, settings, users } from "@/db/schema";
import { createTemplate, listTemplates } from "@/lib/templates";

let db: Db;
vi.mock("@/db/client", () => ({ getDb: () => db }));

import { GET, PUT } from "./route";

const put = (body: unknown) =>
  new Request("http://x/api/settings", { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const get = (qs = "") => new Request(`http://x/api/settings${qs}`);

beforeEach(async () => {
  db = await createTestDb();
  await db.insert(users).values({ email: "o@x.com", passwordHash: "x" });
  await db.insert(exerciseBank).values({ id: "squat", name: "Squat" });
});

describe("/api/settings", () => {
  it("GET returns defaults when no row exists (and uses the device tz fallback once)", async () => {
    const s = await (await GET(get())).json();
    expect(s).toEqual({ units: "lb", timezone: "UTC", restDefaultSec: 60, autoRest: false, goal: null, ownerEmail: "o@x.com" });
    const s2 = await (await GET(get("?tz=America/Chicago"))).json();
    expect(s2.timezone).toBe("America/Chicago");
    // now persisted: a later device zone no longer wins
    expect((await (await GET(get("?tz=Asia/Tokyo"))).json()).timezone).toBe("America/Chicago");
  });

  it("GET includes the owner's email (for the password-manager hint); PUT does not echo it", async () => {
    expect((await (await GET(get())).json()).ownerEmail).toBe("o@x.com");
    const put1 = await (await PUT(put({ autoRest: true }))).json();
    expect(JSON.stringify(put1)).not.toContain("o@x.com");
  });

  it("PUT creates the row when missing and stores valid values", async () => {
    const res = await PUT(put({ timezone: "Europe/Paris", restDefaultSec: 90, autoRest: true }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.settings).toEqual({ units: "lb", timezone: "Europe/Paris", restDefaultSec: 90, autoRest: true, goal: null });
    expect(body.convertedTemplates).toBe(0);
    expect(await db.select().from(settings)).toHaveLength(1);
  });

  it("saves the goal trimmed; blank or null clears it", async () => {
    const goal = async (v: unknown) => (await (await PUT(put({ goal: v }))).json()).settings.goal;
    expect(await goal("  Touch my toes ")).toBe("Touch my toes");
    expect((await (await GET(get())).json()).goal).toBe("Touch my toes");
    expect(await goal("  ")).toBeNull();
    await goal("Again");
    expect(await goal(null)).toBeNull();
  });

  it("rejects invalid units, timezone, rest and autoRest with 400", async () => {
    for (const bad of [{ units: "stone" }, { timezone: "Mars/Base" }, { timezone: "" }, { restDefaultSec: 9 }, { restDefaultSec: 601 },
      { restDefaultSec: 30.5 }, { restDefaultSec: "60" }, { autoRest: "yes" }, { goal: 5 }, { goal: "x".repeat(201) }, { goal: "a\u0000b" }, {}]) {
      expect((await PUT(put(bad))).status, JSON.stringify(bad)).toBe(400);
    }
    expect((await PUT(new Request("http://x/api/settings", { method: "PUT", body: "not json" }))).status).toBe(400);
  });

  it("a template at 22.5 lb switched to kg stores a whole number (10)", async () => {
    await createTemplate(db, { name: "A", items: [{ exerciseId: "squat", trackingType: "weighted_reps", sets: 3, reps: 5, weight: 22.5, unit: "lb" }] });
    const res = await PUT(put({ units: "kg" }));
    const body = await res.json();
    expect(body.settings.units).toBe("kg");
    expect(body.convertedTemplates).toBe(1);
    const [t] = await listTemplates(db);
    expect(t.items[0]).toMatchObject({ weight: 10, unit: "kg" });
  });

  it("PUT units twice converts once", async () => {
    await createTemplate(db, { name: "A", items: [{ exerciseId: "squat", trackingType: "weighted_reps", sets: 3, reps: 5, weight: 100, unit: "lb" }] });
    expect((await (await PUT(put({ units: "kg" }))).json()).convertedTemplates).toBe(1);
    const [t1] = await listTemplates(db);
    expect((await (await PUT(put({ units: "kg" }))).json()).convertedTemplates).toBe(0);
    const [t2] = await listTemplates(db);
    expect(t2.items[0]).toEqual(t1.items[0]);
    expect(t2.items[0]).toMatchObject({ weight: 45, unit: "kg" });
  });

  it("lb -> kg -> lb follows the rounding rules and does not round-trip", async () => {
    await createTemplate(db, { name: "A", items: [{ exerciseId: "squat", trackingType: "weighted_reps", sets: 3, reps: 5, weight: 135, unit: "lb" }] });
    await PUT(put({ units: "kg" }));
    expect((await listTemplates(db))[0].items[0]).toMatchObject({ weight: 60, unit: "kg" }); // 61.2 kg -> step 5
    await PUT(put({ units: "lb" }));
    // 60 kg = 132.3 lb -> step 5 = 130, not the original 135
    expect((await listTemplates(db))[0].items[0]).toMatchObject({ weight: 130, unit: "lb" });
  });

  it("never touches logged history: session sets keep their weight and unit", async () => {
    await db.insert(sessions).values({ id: "11111111-1111-4111-8111-111111111111", status: "completed", startedAt: new Date(), timezone: "UTC" });
    await db.insert(sessionExercises).values({
      id: "22222222-2222-4222-8222-222222222222", sessionId: "11111111-1111-4111-8111-111111111111", position: 0,
      snapshot: { name: "Squat", muscles: [], media: [] }, trackingType: "weighted_reps",
    });
    await db.insert(sessionSets).values({
      id: "33333333-3333-4333-8333-333333333333", sessionExerciseId: "22222222-2222-4222-8222-222222222222",
      setNumber: 1, actualReps: 5, actualWeight: 22.5, unit: "lb", completedAt: new Date(),
    });
    await createTemplate(db, { name: "A", items: [{ exerciseId: "squat", trackingType: "weighted_reps", sets: 3, reps: 5, weight: 22.5, unit: "lb" }] });
    await PUT(put({ units: "kg" }));
    const [set] = await db.select().from(sessionSets);
    expect(set).toMatchObject({ actualWeight: 22.5, unit: "lb" });
  });
});
