// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb } from "@/db/testDb";
import type { Db } from "@/db/client";
import { exerciseBank, pushJobs, pushSubscriptions, sessionExercises, sessionSets, sessions } from "@/db/schema";
import {
  fireJob, handleCancel, handleFire, handleSchedule, handleSubscribe, handleTest, handleUnsubscribe, shouldSend,
  type PushDeps, type PushSender, type Scheduler, type SignatureVerifier,
} from "./push";

const NOW = 1_800_000_000_000;
const SET_ID = "11111111-1111-4111-8111-111111111111";
const BASE = "https://trainme.example.com";

let db: Db;
let sender: PushSender & { send: ReturnType<typeof vi.fn> };
let scheduler: Scheduler & { publish: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn> };
let verifier: SignatureVerifier & { verify: ReturnType<typeof vi.fn> };
let deps: PushDeps;
let n = 0;

const json = (url: string, method: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${BASE}${url}`, { method, body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } });
const sub = (i: number) => ({ endpoint: `https://push.example.com/send/${i}`, keys: { p256dh: `p${i}`, auth: `a${i}` } });

async function addSub(i: number) {
  await db.insert(pushSubscriptions).values(sub(i));
}
async function addJob(over: Partial<typeof pushJobs.$inferInsert> = {}) {
  await db.insert(pushJobs).values({ setId: SET_ID, endsAt: new Date(NOW - 1000), qstashMessageId: "msg_old", ...over });
}
async function addSet(completed: boolean) {
  const sid = "22222222-2222-4222-8222-222222222222";
  const eid = "33333333-3333-4333-8333-333333333333";
  await db.insert(exerciseBank).values({ id: "plank", name: "Plank" }).onConflictDoNothing();
  await db.insert(sessions).values({ id: sid, status: "active", startedAt: new Date(NOW), timezone: "UTC" });
  await db.insert(sessionExercises).values({ id: eid, sessionId: sid, position: 0, snapshot: { name: "Plank", muscles: [], media: [] }, trackingType: "timed" });
  await db.insert(sessionSets).values({ id: SET_ID, sessionExerciseId: eid, setNumber: 1, completedAt: completed ? new Date(NOW) : null });
}

beforeEach(async () => {
  db = await createTestDb();
  n = 0;
  sender = { send: vi.fn(async () => ({ statusCode: 201 })) };
  scheduler = { publish: vi.fn(async () => ({ messageId: `msg_${++n}` })), cancel: vi.fn(async () => {}) };
  verifier = { verify: vi.fn(async () => true) };
  deps = { db, sender, scheduler, verifier, baseUrl: BASE, now: () => NOW };
});

describe("shouldSend", () => {
  it.each([
    [{ completedAt: null, cancelled: false }, true],
    [{ completedAt: "2026-01-01T00:00:00Z", cancelled: false }, false],
    [{ completedAt: null, cancelled: true }, false],
    [{ completedAt: "2026-01-01T00:00:00Z", cancelled: true }, false],
  ])("%j -> %s", (set, want) => expect(shouldSend(set)).toBe(want));
});

describe("POST /api/push/fire", () => {
  const fire = (headers: Record<string, string> = { "upstash-signature": "sig" }) => json("/api/push/fire", "POST", { setId: SET_ID }, headers);

  it("invalid signature -> 401 and nothing sent", async () => {
    verifier.verify.mockResolvedValue(false);
    await addSub(1); await addJob();
    expect((await handleFire(deps, fire())).status).toBe(401);
    expect(sender.send).not.toHaveBeenCalled();
    expect((await db.select().from(pushJobs))[0].sentAt).toBeNull();
  });

  it("a verifier that throws -> 401", async () => {
    verifier.verify.mockRejectedValue(new Error("bad"));
    await addSub(1); await addJob();
    expect((await handleFire(deps, fire())).status).toBe(401);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("missing signature header -> 401 without even verifying", async () => {
    await addSub(1); await addJob();
    expect((await handleFire(deps, fire({}))).status).toBe(401);
    expect(verifier.verify).not.toHaveBeenCalled();
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("verifies the raw body against the configured callback URL", async () => {
    await handleFire(deps, fire());
    expect(verifier.verify).toHaveBeenCalledWith({ signature: "sig", body: JSON.stringify({ setId: SET_ID }), url: `${BASE}/api/push/fire` });
  });

  it("valid signature + normal job -> 200, pushes to all subscriptions, sets sentAt", async () => {
    await addSub(1); await addSub(2); await addJob();
    const res = await handleFire(deps, fire());
    expect(res.status).toBe(200);
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(sender.send.mock.calls[0][1]).toEqual({ title: "Time's up", body: "Timed set", tag: SET_ID, url: "/workout" });
    expect((await db.select().from(pushJobs))[0].sentAt).not.toBeNull();
  });

  it("uses the stored label in the body text", async () => {
    await addSub(1); await addJob({ label: "Plank" });
    await handleFire(deps, fire());
    expect(sender.send.mock.calls[0][1].body).toBe("Plank");
  });

  it("is idempotent: a second fire does not send again", async () => {
    await addSub(1); await addJob();
    await handleFire(deps, fire());
    const res = await handleFire(deps, fire());
    expect(res.status).toBe(200);
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it("completed set in the DB -> 200, no send", async () => {
    await addSub(1); await addJob(); await addSet(true);
    expect((await handleFire(deps, fire())).status).toBe(200);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("set exists but is not completed -> sends", async () => {
    await addSub(1); await addJob(); await addSet(false);
    await handleFire(deps, fire());
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it("cancelled job -> 200, no send", async () => {
    await addSub(1); await addJob({ cancelledAt: new Date(NOW - 500) });
    expect((await handleFire(deps, fire())).status).toBe(200);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("missing job -> 200, no send", async () => {
    await addSub(1);
    expect((await handleFire(deps, fire())).status).toBe(200);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("a stale message that fires before the (adjusted) end time does not send", async () => {
    await addSub(1); await addJob({ endsAt: new Date(NOW + 60_000) });
    expect((await handleFire(deps, fire())).status).toBe(200);
    expect(sender.send).not.toHaveBeenCalled();
  });

  it("deletes a subscription that answers 410 (and 404) but keeps the others", async () => {
    await addSub(1); await addSub(2); await addSub(3); await addJob();
    sender.send.mockImplementation(async (s: { endpoint: string }) => ({ statusCode: s.endpoint.endsWith("/1") ? 410 : s.endpoint.endsWith("/2") ? 404 : 201 }));
    const summary = await fireJob(deps, SET_ID);
    expect(summary).toMatchObject({ status: "sent", sent: 1, removed: 2 });
    expect((await db.select().from(pushSubscriptions)).map((r) => r.endpoint)).toEqual(["https://push.example.com/send/3"]);
  });

  it("a sender that throws with statusCode 410 also removes the subscription; other errors keep it", async () => {
    await addSub(1); await addSub(2); await addJob();
    sender.send.mockImplementation(async (s: { endpoint: string }) => { throw Object.assign(new Error("x"), { statusCode: s.endpoint.endsWith("/1") ? 410 : 500 }); });
    const summary = await fireJob(deps, SET_ID);
    expect(summary).toMatchObject({ sent: 0, removed: 1, failed: 1 });
    expect(await db.select().from(pushSubscriptions)).toHaveLength(1);
  });
});

describe("POST /api/push/schedule", () => {
  const sched = (body: unknown) => handleSchedule(deps, json("/api/push/schedule", "POST", body));

  it("publishes to the callback URL with notBefore in seconds and stores the job", async () => {
    const endsAt = NOW + 30_000;
    const res = await sched({ setId: "set-1", endsAt, label: "Plank" });
    expect(res.status).toBe(200);
    expect(scheduler.publish).toHaveBeenCalledWith({ url: `${BASE}/api/push/fire`, body: JSON.stringify({ setId: "set-1" }), notBefore: endsAt / 1000 });
    const [job] = await db.select().from(pushJobs);
    expect(job).toMatchObject({ setId: "set-1", qstashMessageId: "msg_1", cancelledAt: null, sentAt: null, label: "Plank" });
    expect(job.endsAt.getTime()).toBe(endsAt);
  });

  it("re-scheduling replaces the job: cancels the old message, resets flags, stores the new id", async () => {
    await sched({ setId: "set-1", endsAt: NOW + 30_000 });
    await db.update(pushJobs).set({ cancelledAt: new Date(NOW), sentAt: new Date(NOW) }).where(eq(pushJobs.setId, "set-1"));
    await sched({ setId: "set-1", endsAt: NOW + 45_000 });
    expect(scheduler.cancel).toHaveBeenCalledWith("msg_1");
    const rows = await db.select().from(pushJobs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ qstashMessageId: "msg_2", cancelledAt: null, sentAt: null });
  });

  it("still re-schedules when cancelling the old message fails", async () => {
    await sched({ setId: "set-1", endsAt: NOW + 30_000 });
    scheduler.cancel.mockRejectedValue(new Error("gone"));
    expect((await sched({ setId: "set-1", endsAt: NOW + 45_000 })).status).toBe(200);
    expect((await db.select().from(pushJobs))[0].qstashMessageId).toBe("msg_2");
  });

  it("validates input", async () => {
    const bad: unknown[] = [
      { setId: "x", endsAt: NOW - 5_001 },
      { setId: "x", endsAt: NOW + 2 * 3600_000 + 1 },
      { setId: "", endsAt: NOW + 1000 },
      { setId: "a".repeat(101), endsAt: NOW + 1000 },
      { setId: 5, endsAt: NOW + 1000 },
      { setId: "x", endsAt: "soon" },
      { setId: "x", endsAt: Number.NaN },
      { setId: "x", endsAt: NOW + 1000, label: "l".repeat(81) },
      { setId: "x", endsAt: NOW + 1000, label: 4 },
      null,
    ];
    for (const b of bad) expect((await sched(b)).status, JSON.stringify(b)).toBe(400);
    expect(scheduler.publish).not.toHaveBeenCalled();
  });

  it("accepts the window edges (now-5s and now+2h)", async () => {
    expect((await sched({ setId: "a", endsAt: NOW - 5_000 })).status).toBe(200);
    expect((await sched({ setId: "b", endsAt: NOW + 2 * 3600_000 })).status).toBe(200);
  });

  it("a publish failure -> 502 and no scheduled job claims a message", async () => {
    scheduler.publish.mockRejectedValue(new Error("down"));
    expect((await sched({ setId: "set-1", endsAt: NOW + 1000 })).status).toBe(502);
  });

  it("503 when push is not configured", async () => {
    const res = await handleSchedule(null, json("/api/push/schedule", "POST", { setId: "x", endsAt: NOW + 1000 }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "push not configured" });
  });
});

describe("races and retries", () => {
  const fire = () => json("/api/push/fire", "POST", { setId: SET_ID }, { "upstash-signature": "sig" });

  it("a stale cancel (old message id) leaves a newer job un-cancelled", async () => {
    await addJob({ qstashMessageId: "msg_2" });
    // the cancel request read msg_1 earlier; simulate by racing: schedule replaced the row before the cancel update
    const orig = db.select.bind(db);
    let first = true;
    // @ts-expect-error test shim: make the cancel's initial read return the old id
    db.select = (...a: unknown[]) => {
      const q = (orig as (...x: unknown[]) => { from: (t: unknown) => { where: (w: unknown) => Promise<unknown[]> } })(...a);
      if (!first) return q;
      first = false;
      return { from: () => ({ where: async () => [{ setId: SET_ID, qstashMessageId: "msg_1", endsAt: new Date(NOW) }] }) } as unknown as typeof q;
    };
    expect((await handleCancel(deps, json("/api/push/cancel", "POST", { setId: SET_ID }))).status).toBe(200);
    db.select = orig as typeof db.select;
    expect((await db.select().from(pushJobs))[0].cancelledAt).toBeNull();
    expect(scheduler.cancel).not.toHaveBeenCalled();
  });

  it("schedule then a late cancel of the previous schedule keeps the job live and fire sends", async () => {
    await addSub(1);
    await handleSchedule(deps, json("/api/push/schedule", "POST", { setId: SET_ID, endsAt: NOW + 1000 }));
    await handleSchedule(deps, json("/api/push/schedule", "POST", { setId: SET_ID, endsAt: NOW + 2000 }));
    const [job] = await db.select().from(pushJobs);
    expect(job.qstashMessageId).toBe("msg_2");
    expect(job.cancelledAt).toBeNull();
    deps = { ...deps, now: () => NOW + 3000 };
    await handleFire(deps, fire());
    expect(sender.send).toHaveBeenCalledTimes(1);
  });

  it("two schedules in a row leave exactly one live job", async () => {
    await handleSchedule(deps, json("/api/push/schedule", "POST", { setId: "s", endsAt: NOW + 1000 }));
    await handleSchedule(deps, json("/api/push/schedule", "POST", { setId: "s", endsAt: NOW + 2000 }));
    const rows = await db.select().from(pushJobs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ qstashMessageId: "msg_2", cancelledAt: null });
    expect(scheduler.cancel).toHaveBeenCalledWith("msg_1");
  });

  it("send failure with nothing delivered releases the claim and answers 500 (QStash retries)", async () => {
    await addSub(1); await addJob();
    sender.send.mockResolvedValue({ statusCode: 503 });
    expect((await handleFire(deps, fire())).status).toBe(500);
    expect((await db.select().from(pushJobs))[0].sentAt).toBeNull();
    sender.send.mockResolvedValue({ statusCode: 201 });
    expect((await handleFire(deps, fire())).status).toBe(200);
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect((await db.select().from(pushJobs))[0].sentAt).not.toBeNull();
  });

  it("a thrown sender error without a status also retries; past endsAt+120s it stops and expires the job", async () => {
    await addSub(1); await addJob();
    sender.send.mockRejectedValue(new Error("net"));
    expect((await handleFire(deps, fire())).status).toBe(500);
    deps = { ...deps, now: () => NOW - 1000 + 121_000 };
    expect((await handleFire(deps, fire())).status).toBe(200);
    expect((await db.select().from(pushJobs))[0].cancelledAt).not.toBeNull();
  });

  it("partial success stays claimed", async () => {
    await addSub(1); await addSub(2); await addJob();
    sender.send.mockImplementation(async (s: { endpoint: string }) => ({ statusCode: s.endpoint.endsWith("/1") ? 503 : 201 }));
    expect((await handleFire(deps, fire())).status).toBe(200);
    expect((await db.select().from(pushJobs))[0].sentAt).not.toBeNull();
  });

  it("subscribe DB errors answer a generic 500 without leaking the endpoint", async () => {
    const broken = { insert: () => { throw new Error("params: https://push.example.com/send/1 p1 a1"); } } as unknown as Db;
    const res = await handleSubscribe(broken, json("/api/push/subscribe", "POST", sub(1)));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("push.example.com");
  });
});

describe("POST /api/push/cancel", () => {
  it("marks cancelledAt and cancels the QStash message", async () => {
    await addJob();
    const res = await handleCancel(deps, json("/api/push/cancel", "POST", { setId: SET_ID }));
    expect(res.status).toBe(200);
    expect(scheduler.cancel).toHaveBeenCalledWith("msg_old");
    expect((await db.select().from(pushJobs))[0].cancelledAt).not.toBeNull();
  });

  it("unknown set is a harmless 200; bad body 400; unconfigured 503", async () => {
    expect((await handleCancel(deps, json("/api/push/cancel", "POST", { setId: "nope" }))).status).toBe(200);
    expect((await handleCancel(deps, json("/api/push/cancel", "POST", { setId: 3 }))).status).toBe(400);
    expect((await handleCancel(null, json("/api/push/cancel", "POST", { setId: "x" }))).status).toBe(503);
  });

  it("a QStash failure does not fail the cancel", async () => {
    await addJob();
    scheduler.cancel.mockRejectedValue(new Error("x"));
    expect((await handleCancel(deps, json("/api/push/cancel", "POST", { setId: SET_ID }))).status).toBe(200);
    expect((await db.select().from(pushJobs))[0].cancelledAt).not.toBeNull();
  });
});

describe("subscribe / unsubscribe", () => {
  it("rejects non-https endpoints and bad keys with 400", async () => {
    for (const b of [
      { endpoint: "http://push.example.com/x", keys: { p256dh: "p", auth: "a" } },
      { endpoint: "not a url", keys: { p256dh: "p", auth: "a" } },
      { endpoint: "https://push.example.com/x", keys: { p256dh: "", auth: "a" } },
      { endpoint: "https://push.example.com/x" },
      {},
    ]) expect((await handleSubscribe(deps.db, json("/api/push/subscribe", "POST", b))).status, JSON.stringify(b)).toBe(400);
    expect(await db.select().from(pushSubscriptions)).toHaveLength(0);
  });

  it("upserts by endpoint (updates keys, no duplicate)", async () => {
    const s = sub(1);
    expect((await handleSubscribe(db, json("/api/push/subscribe", "POST", s))).status).toBe(200);
    await handleSubscribe(db, json("/api/push/subscribe", "POST", { ...s, keys: { p256dh: "new", auth: "new2" } }));
    const rows = await db.select().from(pushSubscriptions);
    expect(rows).toHaveLength(1);
    expect(rows[0].keys).toEqual({ p256dh: "new", auth: "new2" });
  });

  it("DELETE removes by endpoint", async () => {
    await addSub(1); await addSub(2);
    expect((await handleUnsubscribe(db, json("/api/push/subscribe", "DELETE", { endpoint: sub(1).endpoint }))).status).toBe(200);
    expect(await db.select().from(pushSubscriptions)).toHaveLength(1);
    expect((await handleUnsubscribe(db, json("/api/push/subscribe", "DELETE", {}))).status).toBe(400);
  });
});

describe("POST /api/push/test", () => {
  it("sends a test push to every stored subscription via the sender", async () => {
    await addSub(1); await addSub(2);
    const res = await handleTest(deps);
    expect(res.status).toBe(200);
    expect(sender.send).toHaveBeenCalledTimes(2);
    expect(sender.send.mock.calls[0][1]).toMatchObject({ title: "TrainMe test", url: "/settings" });
    expect(await res.json()).toMatchObject({ sent: 2 });
  });

  it("503 when not configured; 409 when no subscription", async () => {
    expect((await handleTest(null)).status).toBe(503);
    expect((await handleTest(deps)).status).toBe(409);
  });
});
