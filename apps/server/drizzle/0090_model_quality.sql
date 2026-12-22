CREATE TABLE "nni_quality_policies" (
  "project_id" uuid PRIMARY KEY REFERENCES "projects"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "rules" jsonb NOT NULL
);
