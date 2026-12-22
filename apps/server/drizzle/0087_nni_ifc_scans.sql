CREATE TABLE "nni_ifc_scans" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "models" jsonb NOT NULL,
  "type" text NOT NULL,
  "tolerance_mm" real NOT NULL,
  "status" text DEFAULT 'queued' NOT NULL,
  "count" integer DEFAULT 0 NOT NULL,
  "error" text,
  "pairs" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "nni_ifc_scans_project_idx" ON "nni_ifc_scans" ("project_id", "created_at");
