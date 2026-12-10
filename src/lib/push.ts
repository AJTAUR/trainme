import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { pushJobs, pushSubscriptions, sessionSets } from "@/db/schema";

/** Notification payload. Deliberately contains no personal data. */
export type PushPayload = { title: string; body: string; tag: string; url: string };
export type StoredSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Sends one Web Push. Resolves with the push service HTTP status (does not throw for 4xx/5xx). */
export interface PushSender {
  send(sub: StoredSubscription, payload: PushPayload): Promise<{ statusCode: number }>;
}
/** Delayed delivery (QStash). `notBefore` is unix SECONDS. */
export interface Scheduler {
  publish(req: { url: string; body: string; notBefore: number }): Promise<{ messageId: string }>;
  cancel(messageId: string): Promise<void>;
}
export interface SignatureVerifier {
  verify(req: { signature: string; body: string; url: string }): Promise<boolean>;
}
export type PushDeps = {
  db: Db; sender: PushSender; scheduler: Scheduler; verifier: SignatureVerifier;
  /** Public https origin QStash calls back (no trailing slash). */
  baseUrl: string;
  now: () => number;
};

const PAST_SLACK_MS = 5_000;
const MAX_AHEAD_MS = 2 * 3600_000;
/** A fire arriving this much before the stored end time is a stale message from before an adjust. */
const EARLY_SLACK_MS = 5_000;
const DEFAULT_LABEL = "Timed set";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function shouldSend(set: { completedAt: string | null; cancelled: boolean }): boolean {
  return set.completedAt === null && !set.cancelled;
}

const reply = (status: number, body: unknown) => Response.json(body, { status });
const NOT_CONFIGURED = () => reply(503, { error: "push not configured" });
const bad = (msg: string) => reply(400, { error: msg });

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const v = await req.json().catch(() => null);
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}
const isSetId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100;

function errStatus(e: unknown): number | undefined {
  const s = (e as { statusCode?: unknown } | null)?.statusCode;
  return typeof s === "number" ? s : undefined;
}

/** Best-effort QStash cancel: never throws. */
async function cancelMessage(deps: PushDeps, id: string | null | undefined) {
  if (!id) return;
  try { await deps.scheduler.cancel(id); } catch { /* already delivered or gone */ }
}

type SendSummary = { sent: number; removed: number; failed: number };

/** Sends to every stored subscription; removes ones the push service says are gone (404/410). */
async function sendToAll(deps: PushDeps, payload: PushPayload): Promise<SendSummary & { total: number }> {
  const subs = await deps.db.select().from(pushSubscriptions);
  const out = { total: subs.length, sent: 0, removed: 0, failed: 0 };
  for (const s of subs) {
    let status: number | undefined;
    try {
      status = (await deps.sender.send({ endpoint: s.endpoint, keys: s.keys }, payload)).statusCode;
    } catch (e) {
      status = errStatus(e);
    }
    if (status === 404 || status === 410) {
      await deps.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
      out.removed++;
    } else if (status !== undefined && status >= 200 && status < 300) out.sent++;
    else out.failed++;
  }
  return out;
}

export type FireSummary = { status: "sent" | "skipped" | "retry"; reason?: string } & Partial<SendSummary>;
/** After this long past the end time a failed send is no longer retried. */
const RETRY_WINDOW_MS = 120_000;

/** Fires the alert for a set unless it is missing, sent, cancelled, early or already completed. */
export async function fireJob(deps: PushDeps, setId: string): Promise<FireSummary> {
  const [job] = await deps.db.select().from(pushJobs).where(eq(pushJobs.setId, setId));
  if (!job) return { status: "skipped", reason: "no job" };
  if (job.sentAt) return { status: "skipped", reason: "already sent" };
  if (job.endsAt.getTime() - deps.now() > EARLY_SLACK_MS) return { status: "skipped", reason: "stale message" };

  let completedAt: string | null = null;
  if (UUID_RE.test(setId)) {
    const [set] = await deps.db.select({ completedAt: sessionSets.completedAt }).from(sessionSets).where(eq(sessionSets.id, setId));
    completedAt = set?.completedAt?.toISOString() ?? null;
  }
  if (!shouldSend({ completedAt, cancelled: job.cancelledAt !== null })) {
    return { status: "skipped", reason: completedAt ? "completed" : "cancelled" };
  }

  // Claim atomically so concurrent / retried deliveries cannot both send.
  const claimed = await deps.db
    .update(pushJobs).set({ sentAt: new Date(deps.now()) })
    .where(and(eq(pushJobs.setId, setId), isNull(pushJobs.sentAt), isNull(pushJobs.cancelledAt)))
    .returning({ setId: pushJobs.setId });
  if (claimed.length === 0) return { status: "skipped", reason: "already sent" };

  const { sent, removed, failed } = await sendToAll(deps, { title: "Time's up", body: job.label || DEFAULT_LABEL, tag: setId, url: "/workout" });
  if (sent === 0 && failed > 0) {
    // Only touch the job we claimed: a newer schedule (different endsAt/last_seq) must not be cancelled.
    const mine = and(eq(pushJobs.setId, setId), eq(pushJobs.endsAt, job.endsAt), eq(pushJobs.lastSeq, job.lastSeq));
    // Nothing got through (push service 5xx / network): release the claim so QStash can retry.
    if (deps.now() > job.endsAt.getTime() + RETRY_WINDOW_MS) {
      await deps.db.update(pushJobs).set({ cancelledAt: new Date(deps.now()) }).where(mine);
      return { status: "skipped", reason: "expired", sent, removed, failed };
    }
    await deps.db.update(pushJobs).set({ sentAt: null }).where(mine);
    return { status: "retry", sent, removed, failed };
  }
  return { status: "sent", sent, removed, failed };
}

/** QStash callback. Public route: the signature over the RAW body is the only authentication. */
export async function handleFire(deps: PushDeps | null, req: Request): Promise<Response> {
  if (!deps) return NOT_CONFIGURED();
  const signature = req.headers.get("upstash-signature");
  if (!signature) return reply(401, { error: "Unauthorized" });
  const body = await req.text();
  let ok = false;
  try {
    ok = await deps.verifier.verify({ signature, body, url: `${deps.baseUrl}/api/push/fire` });
  } catch { ok = false; }
  if (!ok) return reply(401, { error: "Unauthorized" });

  let setId: unknown;
  try { setId = (JSON.parse(body) as { setId?: unknown }).setId; } catch { setId = undefined; }
  // Valid but unusable message: 200 so QStash does not retry it.
  if (!isSetId(setId)) return reply(200, { status: "skipped", reason: "bad body" });
  const summary = await fireJob(deps, setId);
  return reply(summary.status === "retry" ? 500 : 200, summary);
}

const isSeq = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

/**
 * Schedule (or re-schedule) a set's alert. `seq` is a client-side monotonically
 * increasing number: requests can be reordered on the network, so the guarded
 * upsert only applies when seq is strictly greater than the stored last_seq
 * (atomic in SQL). QStash side effects happen only after that write succeeds.
 */
export async function handleSchedule(deps: PushDeps | null, req: Request): Promise<Response> {
  if (!deps) return NOT_CONFIGURED();
  const b = await readJson(req);
  if (!b) return bad("Invalid JSON");
  const { setId, endsAt, label, seq } = b;
  const now = deps.now();
  if (!isSetId(setId)) return bad("Invalid setId");
  if (!isSeq(seq)) return bad("Invalid seq");
  if (typeof endsAt !== "number" || !Number.isFinite(endsAt) || endsAt < now - PAST_SLACK_MS || endsAt > now + MAX_AHEAD_MS) {
    return bad("Invalid endsAt");
  }
  if (label !== undefined && (typeof label !== "string" || label.length > 80)) return bad("Invalid label");

  const [existing] = await deps.db.select({ id: pushJobs.qstashMessageId }).from(pushJobs).where(eq(pushJobs.setId, setId));
  const values = { endsAt: new Date(endsAt), label: label?.trim() || null, cancelledAt: null, sentAt: null, lastSeq: seq };
  const applied = await deps.db
    .insert(pushJobs).values({ setId, ...values })
    .onConflictDoUpdate({ target: pushJobs.setId, set: values, setWhere: sql`${pushJobs.lastSeq} < ${seq}` })
    .returning({ setId: pushJobs.setId });
  if (applied.length === 0) return reply(200, { ignored: "stale" });

  await cancelMessage(deps, existing?.id);
  let messageId: string;
  try {
    ({ messageId } = await deps.scheduler.publish({
      url: `${deps.baseUrl}/api/push/fire`, body: JSON.stringify({ setId }), notBefore: Math.ceil(endsAt / 1000),
    }));
  } catch {
    return reply(502, { error: "could not schedule" });
  }
  const stored = await deps.db
    .update(pushJobs).set({ qstashMessageId: messageId })
    .where(and(eq(pushJobs.setId, setId), eq(pushJobs.lastSeq, seq)))
    .returning({ setId: pushJobs.setId });
  // A newer schedule/cancel won in between: our message is an orphan (the stale guard skips it anyway).
  if (stored.length === 0) await cancelMessage(deps, messageId);
  return reply(200, { ok: true });
}

/** Cancel is applied only if its seq beats the stored last_seq, so a late cancel can never kill a newer schedule. */
export async function handleCancel(deps: PushDeps | null, req: Request): Promise<Response> {
  if (!deps) return NOT_CONFIGURED();
  const b = await readJson(req);
  if (!b || !isSetId(b.setId)) return bad("Invalid setId");
  if (!isSeq(b.seq)) return bad("Invalid seq");
  const updated = await deps.db
    .update(pushJobs).set({ cancelledAt: new Date(deps.now()), lastSeq: b.seq })
    .where(and(eq(pushJobs.setId, b.setId), sql`${pushJobs.lastSeq} < ${b.seq}`))
    .returning({ id: pushJobs.qstashMessageId });
  if (updated.length === 0) return reply(200, { ignored: "stale" });
  await cancelMessage(deps, updated[0].id);
  return reply(200, { ok: true });
}

function parseSubscription(b: Record<string, unknown> | null): StoredSubscription | null {
  if (!b || typeof b.endpoint !== "string" || b.endpoint.length > 2000) return null;
  try { if (new URL(b.endpoint).protocol !== "https:") return null; } catch { return null; }
  const k = b.keys as { p256dh?: unknown; auth?: unknown } | undefined;
  const ok = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 300;
  if (!k || !ok(k.p256dh) || !ok(k.auth)) return null;
  return { endpoint: b.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } };
}

export async function handleSubscribe(db: Db, req: Request): Promise<Response> {
  const sub = parseSubscription(await readJson(req));
  if (!sub) return bad("Invalid subscription");
  try {
    await db.insert(pushSubscriptions).values(sub).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { keys: sub.keys } });
  } catch {
    // Driver errors embed query params (endpoint, keys): never surface or log them.
    return reply(500, { error: "could not save subscription" });
  }
  return reply(200, { ok: true });
}

export async function handleUnsubscribe(db: Db, req: Request): Promise<Response> {
  const b = await readJson(req);
  if (!b || typeof b.endpoint !== "string" || !b.endpoint) return bad("Invalid endpoint");
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, b.endpoint));
  return reply(200, { ok: true });
}

export async function handleTest(deps: PushDeps | null): Promise<Response> {
  if (!deps) return NOT_CONFIGURED();
  const r = await sendToAll(deps, { title: "TrainMe test", body: "Alerts are working", tag: "test", url: "/settings" });
  if (r.total === 0) return reply(409, { error: "no subscription" });
  return reply(200, { sent: r.sent, removed: r.removed, failed: r.failed });
}
