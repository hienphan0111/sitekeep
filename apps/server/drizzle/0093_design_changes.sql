CREATE TABLE "nni_design_policies" (
  "project_id" uuid PRIMARY KEY REFERENCES "projects"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "approver_ids" jsonb NOT NULL,
  "last_number" integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE "nni_design_changes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "number" integer NOT NULL,
  "file_id" uuid NOT NULL REFERENCES "files"("id") ON DELETE CASCADE,
  "proposal" jsonb NOT NULL,
  "status" text NOT NULL DEFAULT 'review',
  "step" integer NOT NULL DEFAULT 0,
  "revision" integer NOT NULL DEFAULT 1,
  "verification" jsonb,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nni_design_number" ON "nni_design_changes" ("project_id","number");
--> statement-breakpoint
CREATE TABLE "nni_design_events" (
  "change_id" uuid NOT NULL REFERENCES "nni_design_changes"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "event" jsonb NOT NULL,
  PRIMARY KEY ("change_id","revision")
);
