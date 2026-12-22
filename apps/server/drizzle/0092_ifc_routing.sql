ALTER TABLE "nni_ifc_scans" ADD COLUMN "routing" jsonb NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE "nni_ifc_scans" ADD COLUMN "dispatch" jsonb;
--> statement-breakpoint
CREATE TABLE "nni_ifc_geometry" (
  "version_id" uuid PRIMARY KEY REFERENCES "file_versions"("id") ON DELETE CASCADE,
  "classes" jsonb NOT NULL
);
