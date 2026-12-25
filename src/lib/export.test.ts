// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import {
  exerciseBank, loginAttempts, pushSubscriptions, scheduleOverrides, scheduleVersions,
  sessionExercises, sessionSets, sessions, settings, users,
} from "@/db/schema";
import { createTemplate } from "./templates";
import { buildExport } from "./export";

const SECRET = "s3cret-session-value-that-is-at-least-32-chars";
const S1 = "11111111-1111-4111-8111-111111111111";
const E1 = "22222222-2222-4222-8222-222222222222";
let db: Db;

beforeEach(async () => {
  process.env.SESSION_SECRET = SECRET;
  db = await createTestDb();
  const [u] = await db.insert(users).values({ email: "o@x.com", passwordHash: "$2a$10$HASHHASHHASH" }).returning();
  await db.insert(settings).values({ userId: u.id, timezone: "UTC", units: "kg", goal: "Bend more" });
  await db.insert(exerciseBank).values({ id: "squat", name: "Squat" });
  const t = await createTemplate(db, { 
    name: "A", kind: "backup", durationMins: 25, notes: "Short", sections: [{ name: "Test Block", repeats: 2, items: [
      { exerciseId: "squat", trackingType: "weighted_reps", sets: [{ reps: 5, weight: 60, unit: "kg" }, { reps: 3, weight: 70, unit: "kg" }], note: "Deep" },
    ] }],
  });
  await db.insert(scheduleVersions).values({ effectiveFrom: "2026-12-01", weekdays: [1, 3], assignments: { 1: t.id } });
  await db.insert(scheduleOverrides).values({ date: "2026-12-20", scheduled: true, templateId: t.id });
  await db.insert(sessions).values({ id: S1, status: "completed", startedAt: new Date("2026-12-07T10:00:00Z"), timezone: "UTC" });
  await db.insert(sessionExercises).values({
    id: E1, sessionId: S1, position: 0, trackingType: "weighted_reps",
    snapshot: { name: "Squat", muscles: ["quadriceps"], media: [], exerciseId: "squat", section: "Test Block", sectionRepeats: 2, note: "Deep" },
  });
  await db.insert(sessionSets).values([
    { id: "33333333-3333-4333-8333-333333333333", sessionExerciseId: E1, setNumber: 1, actualReps: 5, actualWeight: 135, unit: "lb", completedAt: new Date() },
    { id: "44444444-4444-4444-8444-444444444444", sessionExerciseId: E1, setNumber: 2, actualReps: 5, actualWeight: 60, unit: "kg", completedAt: new Date() },
  ]);
  await db.insert(pushSubscriptions).values({ endpoint: "https://push.example/abc", keys: { p256dh: "P256KEY", auth: "AUTHKEY" } });
  await db.insert(loginAttempts).values({ key: "1.2.3.4" });
});

describe("buildExport", () => {
  it("includes templates, sessions with snapshots and units, schedule, settings and streak", async () => {
    const out = await buildExport(db, new Date("2026-12-09T12:00:00Z"));
    expect(out.version).toBe(1);
    expect(out.exportedAt).toBe("2026-12-09T12:00:00.000Z");
    expect(out.today).toBe("2026-12-09");
    expect(out.templates).toHaveLength(1);
    expect(out.templates[0].items[0]).toMatchObject({ exerciseId: "squat", weight: 60, unit: "kg" });
    expect(out.sessions).toHaveLength(1);
    const ex = out.sessions[0].exercises[0];
    expect(ex.snapshot).toMatchObject({ name: "Squat", muscles: ["quadriceps"] });
    expect(ex.sets.map((s) => [s.actualWeight, s.unit])).toEqual([[135, "lb"], [60, "kg"]]);
    expect(out.scheduleVersions).toEqual([expect.objectContaining({ effectiveFrom: "2026-12-01", weekdays: [1, 3] })]);
    expect(out.scheduleOverrides).toEqual([expect.objectContaining({ date: "2026-12-20", scheduled: true })]);
    expect(out.settings).toEqual({ units: "kg", timezone: "UTC", restDefaultSec: 60, autoRest: false, goal: "Bend more" });
    expect(out.streak).toHaveProperty("current");
  });

  it("includes the sectioned shape, the weekday plan and where each logged exercise sat", async () => {
    const out = await buildExport(db, new Date("2026-12-09T12:00:00Z"));
    const [t] = out.templates;
    expect(t).toMatchObject({ kind: "backup", durationMins: 25, notes: "Short", sections: [{ name: "Test Block", repeats: 2, items: [
      { exerciseId: "squat", note: "Deep", sets: [{ reps: 5, weight: 60, unit: "kg" }, { reps: 3, weight: 70, unit: "kg" }] },
    ] }] });
    expect(out.scheduleVersions[0].assignments).toEqual({ 1: t.id });
    expect(out.scheduleOverrides[0].templateId).toBe(t.id);
    expect(out.sessions[0].exercises[0].snapshot).toMatchObject({ section: "Test Block", sectionRepeats: 2, note: "Deep" });
  });

  it("never contains password hashes, secrets, login attempts or push subscription keys", async () => {
    const text = JSON.stringify(await buildExport(db, new Date()));
    for (const banned of ["passwordHash", "password_hash", "HASHHASHHASH", "loginAttempts", "login_attempts", "1.2.3.4",
      "pushSubscriptions", "push_subscriptions", "P256KEY", "AUTHKEY", "push.example", SECRET, "o@x.com"]) {
      expect(text, banned).not.toContain(banned);
    }
  });
});
