import { sql } from "drizzle-orm";
import {
  bigint, boolean, check, date, doublePrecision, index, integer, jsonb, numeric,
  pgTable, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

const tstz = (name: string) => timestamp(name, { withTimezone: true });
const weight = (name: string) => numeric(name, { precision: 8, scale: 2, mode: "number" });

export type SessionStatus = "active" | "paused" | "completed" | "abandoned";
export type TrackingType = "weighted_reps" | "bodyweight_reps" | "timed" | "distance" | "assisted";
export type WeightUnit = "lb" | "kg";
/**
 * Snapshot of an exercise at workout time. `exerciseId`, `mediaUrl` and
 * `targetDurationSec` were added later and are optional so older rows stay valid.
 */
export type ExerciseSnapshot = {
  name: string;
  muscles: string[];
  media: string[];
  /** exercise_bank id the snapshot was taken from (matches "last time" lookups). */
  exerciseId?: string;
  /** Owner-supplied media override at workout time. */
  mediaUrl?: string | null;
  /** Target seconds per set for timed exercises (the set rows hold actual durations). */
  targetDurationSec?: number;
};

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  // Single-user app: at most one row (every row has the same index key), enforced by the database.
  () => [uniqueIndex("users_single_owner").on(sql`(true)`)],
).enableRLS();

export const settings = pgTable(
  "settings",
  {
    userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    units: text("units").$type<WeightUnit>().notNull().default("lb"),
    timezone: text("timezone").notNull().default("UTC"),
    restDefaultSec: integer("rest_default_sec").notNull().default(60),
    autoRest: boolean("auto_rest").notNull().default(false),
  },
  (t) => [check("settings_units_check", sql`${t.units} in ('lb','kg')`)],
).enableRLS();

export const exerciseBank = pgTable("exercise_bank", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  primaryMuscles: text("primary_muscles").array().notNull().default(sql`'{}'::text[]`),
  secondaryMuscles: text("secondary_muscles").array().notNull().default(sql`'{}'::text[]`),
  equipment: text("equipment"),
  category: text("category"),
  instructions: text("instructions").array().notNull().default(sql`'{}'::text[]`),
  imagePaths: text("image_paths").array().notNull().default(sql`'{}'::text[]`),
  mediaUrl: text("media_url"),
  sourceSha: text("source_sha"),
}).enableRLS();

export const workoutTemplates = pgTable("workout_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: tstz("created_at").notNull().defaultNow(),
  updatedAt: tstz("updated_at").notNull().defaultNow(),
}).enableRLS();

export const workoutTemplateItems = pgTable(
  "workout_template_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    templateId: uuid("template_id").notNull().references(() => workoutTemplates.id, { onDelete: "cascade" }),
    exerciseId: text("exercise_id").notNull().references(() => exerciseBank.id),
    position: integer("position").notNull(),
    trackingType: text("tracking_type").$type<TrackingType>().notNull().default("weighted_reps"),
    targetSets: integer("target_sets").notNull().default(3),
    targetReps: integer("target_reps"),
    targetWeight: weight("target_weight"),
    unit: text("unit").$type<WeightUnit>().notNull().default("lb"),
    durationSec: integer("duration_sec"),
    restSec: integer("rest_sec"),
  },
  (t) => [
    check("wti_unit_check", sql`${t.unit} in ('lb','kg')`),
    check(
      "wti_tracking_check",
      sql`${t.trackingType} in ('weighted_reps','bodyweight_reps','timed','distance','assisted')`,
    ),
    index("wti_template_idx").on(t.templateId),
  ],
).enableRLS();

export const scheduleVersions = pgTable("schedule_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
  weekdays: integer("weekdays").array().notNull(),
  templateId: uuid("template_id").references(() => workoutTemplates.id, { onDelete: "set null" }),
  createdAt: tstz("created_at").notNull().defaultNow(),
}).enableRLS();

export const scheduleOverrides = pgTable(
  "schedule_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    date: date("date", { mode: "string" }).notNull(),
    scheduled: boolean("scheduled").notNull(),
  },
  (t) => [unique("schedule_overrides_date_unique").on(t.date)],
).enableRLS();

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey(),
    status: text("status").$type<SessionStatus>().notNull(),
    startedAt: tstz("started_at").notNull(),
    endedAt: tstz("ended_at"),
    pausedMs: integer("paused_ms").notNull().default(0),
    timezone: text("timezone").notNull(),
    receivedAt: tstz("received_at"),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("sessions_status_check", sql`${t.status} in ('active','paused','completed','abandoned')`),
    index("sessions_started_idx").on(t.startedAt),
  ],
).enableRLS();

export const sessionExercises = pgTable(
  "session_exercises",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    snapshot: jsonb("snapshot").$type<ExerciseSnapshot>().notNull(),
    trackingType: text("tracking_type").$type<TrackingType>().notNull(),
    replacedFrom: text("replaced_from"),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "se_tracking_check",
      sql`${t.trackingType} in ('weighted_reps','bodyweight_reps','timed','distance','assisted')`,
    ),
    index("se_session_idx").on(t.sessionId),
  ],
).enableRLS();

export const sessionSets = pgTable(
  "session_sets",
  {
    id: uuid("id").primaryKey(),
    sessionExerciseId: uuid("session_exercise_id")
      .notNull()
      .references(() => sessionExercises.id, { onDelete: "cascade" }),
    setNumber: integer("set_number").notNull(),
    targetReps: integer("target_reps"),
    targetWeight: weight("target_weight"),
    actualReps: integer("actual_reps"),
    actualWeight: weight("actual_weight"),
    unit: text("unit").$type<WeightUnit>().notNull().default("lb"),
    durationSec: integer("duration_sec"),
    distance: doublePrecision("distance"),
    completedAt: tstz("completed_at"),
    note: text("note"),
    updatedAt: tstz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("ss_unit_check", sql`${t.unit} in ('lb','kg')`),
    index("ss_exercise_idx").on(t.sessionExerciseId),
  ],
).enableRLS();

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  endpoint: text("endpoint").notNull().unique(),
  keys: jsonb("keys").$type<{ p256dh: string; auth: string }>().notNull(),
  createdAt: tstz("created_at").notNull().defaultNow(),
}).enableRLS();

/** One scheduled QStash push per timed set (keyed by the client's set id). */
export const pushJobs = pgTable("push_jobs", {
  setId: text("set_id").primaryKey(),
  endsAt: tstz("ends_at").notNull(),
  qstashMessageId: text("qstash_message_id"),
  /** Exercise name used as the notification body (no personal data beyond that). */
  label: text("label"),
  /** Highest client sequence number applied; older schedule/cancel requests are ignored. */
  lastSeq: bigint("last_seq", { mode: "number" }).notNull().default(0),
  createdAt: tstz("created_at").notNull().defaultNow(),
  cancelledAt: tstz("cancelled_at"),
  sentAt: tstz("sent_at"),
}).enableRLS();

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    attemptedAt: tstz("attempted_at").notNull().defaultNow(),
  },
  (t) => [index("login_attempts_key_idx").on(t.key, t.attemptedAt)],
).enableRLS();
