CREATE TABLE "exercise_bank" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"primary_muscles" text[] DEFAULT '{}'::text[] NOT NULL,
	"secondary_muscles" text[] DEFAULT '{}'::text[] NOT NULL,
	"equipment" text,
	"category" text,
	"instructions" text[] DEFAULT '{}'::text[] NOT NULL,
	"image_paths" text[] DEFAULT '{}'::text[] NOT NULL,
	"media_url" text,
	"source_sha" text
);
--> statement-breakpoint
CREATE TABLE "login_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"attempted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"endpoint" text NOT NULL,
	"keys" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "push_subscriptions_endpoint_unique" UNIQUE("endpoint")
);
--> statement-breakpoint
CREATE TABLE "schedule_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"date" date NOT NULL,
	"scheduled" boolean NOT NULL,
	CONSTRAINT "schedule_overrides_date_unique" UNIQUE("date")
);
--> statement-breakpoint
CREATE TABLE "schedule_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"effective_from" date NOT NULL,
	"weekdays" integer[] NOT NULL,
	"template_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session_exercises" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"tracking_type" text NOT NULL,
	"replaced_from" text,
	CONSTRAINT "se_tracking_check" CHECK ("session_exercises"."tracking_type" in ('weighted_reps','bodyweight_reps','timed','distance','assisted'))
);
--> statement-breakpoint
CREATE TABLE "session_sets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_exercise_id" uuid NOT NULL,
	"set_number" integer NOT NULL,
	"target_reps" integer,
	"target_weight" numeric(8, 2),
	"actual_reps" integer,
	"actual_weight" numeric(8, 2),
	"unit" text DEFAULT 'lb' NOT NULL,
	"duration_sec" integer,
	"distance" double precision,
	"completed_at" timestamp with time zone,
	"note" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ss_unit_check" CHECK ("session_sets"."unit" in ('lb','kg'))
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"paused_ms" integer DEFAULT 0 NOT NULL,
	"timezone" text NOT NULL,
	"received_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_status_check" CHECK ("sessions"."status" in ('active','paused','completed','abandoned'))
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"units" text DEFAULT 'lb' NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"rest_default_sec" integer DEFAULT 60 NOT NULL,
	"auto_rest" boolean DEFAULT false NOT NULL,
	CONSTRAINT "settings_units_check" CHECK ("settings"."units" in ('lb','kg'))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "workout_template_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"exercise_id" text NOT NULL,
	"position" integer NOT NULL,
	"tracking_type" text DEFAULT 'weighted_reps' NOT NULL,
	"target_sets" integer DEFAULT 3 NOT NULL,
	"target_reps" integer,
	"target_weight" numeric(8, 2),
	"unit" text DEFAULT 'lb' NOT NULL,
	"duration_sec" integer,
	"rest_sec" integer,
	CONSTRAINT "wti_unit_check" CHECK ("workout_template_items"."unit" in ('lb','kg')),
	CONSTRAINT "wti_tracking_check" CHECK ("workout_template_items"."tracking_type" in ('weighted_reps','bodyweight_reps','timed','distance','assisted'))
);
--> statement-breakpoint
CREATE TABLE "workout_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "schedule_versions" ADD CONSTRAINT "schedule_versions_template_id_workout_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."workout_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_exercises" ADD CONSTRAINT "session_exercises_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_sets" ADD CONSTRAINT "session_sets_session_exercise_id_session_exercises_id_fk" FOREIGN KEY ("session_exercise_id") REFERENCES "public"."session_exercises"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD CONSTRAINT "workout_template_items_template_id_workout_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."workout_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD CONSTRAINT "workout_template_items_exercise_id_exercise_bank_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercise_bank"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "login_attempts_key_idx" ON "login_attempts" USING btree ("key","attempted_at");--> statement-breakpoint
CREATE INDEX "se_session_idx" ON "session_exercises" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "ss_exercise_idx" ON "session_sets" USING btree ("session_exercise_id");--> statement-breakpoint
CREATE INDEX "sessions_started_idx" ON "sessions" USING btree ("started_at");--> statement-breakpoint
CREATE INDEX "wti_template_idx" ON "workout_template_items" USING btree ("template_id");