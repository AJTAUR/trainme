ALTER TABLE "schedule_overrides" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "schedule_versions" ADD COLUMN "assignments" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "goal" text;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD COLUMN "section" text DEFAULT 'Workout' NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD COLUMN "section_position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD COLUMN "section_repeats" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD COLUMN "sets_detail" jsonb;--> statement-breakpoint
ALTER TABLE "workout_templates" ADD COLUMN "kind" text DEFAULT 'main' NOT NULL;--> statement-breakpoint
ALTER TABLE "workout_templates" ADD COLUMN "duration_mins" integer;--> statement-breakpoint
ALTER TABLE "workout_templates" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "schedule_overrides" ADD CONSTRAINT "schedule_overrides_template_id_workout_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."workout_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_template_items" ADD CONSTRAINT "wti_section_repeats_check" CHECK ("workout_template_items"."section_repeats" between 1 and 20);--> statement-breakpoint
ALTER TABLE "workout_templates" ADD CONSTRAINT "wt_kind_check" CHECK ("workout_templates"."kind" in ('main','extra','backup'));