CREATE TABLE "nni_quality_tracks" (
  "file_id" uuid PRIMARY KEY REFERENCES "files"("id") ON DELETE CASCADE,
  "owner_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "company_id" uuid REFERENCES "companies"("id") ON DELETE SET NULL,
  "from_version" integer NOT NULL,
  "watching" boolean NOT NULL,
  "assignment" jsonb,
  "rule_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nni_quality_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "file_id" uuid NOT NULL REFERENCES "files"("id") ON DELETE CASCADE,
  "version_id" uuid NOT NULL REFERENCES "file_versions"("id") ON DELETE CASCADE,
  "company_id" uuid REFERENCES "companies"("id") ON DELETE SET NULL,
  "version" integer NOT NULL,
  "rule_key" text NOT NULL,
  "revision" integer NOT NULL,
  "automatic" boolean NOT NULL,
  "score" integer NOT NULL,
  "count" integer NOT NULL,
  "findings" jsonb NOT NULL,
  "comparison" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nni_quality_run_version" ON "nni_quality_runs" ("version_id","rule_key");
--> statement-breakpoint
CREATE INDEX "nni_quality_run_file" ON "nni_quality_runs" ("file_id","version");
--> statement-breakpoint
CREATE TABLE "nni_quality_links" (
  "issue_id" uuid PRIMARY KEY REFERENCES "issues"("id") ON DELETE CASCADE,
  "file_id" uuid NOT NULL REFERENCES "files"("id") ON DELETE CASCADE,
  "finding_key" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nni_quality_link_key" ON "nni_quality_links" ("file_id","finding_key");
