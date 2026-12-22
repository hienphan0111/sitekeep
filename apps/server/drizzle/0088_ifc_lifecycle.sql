ALTER TABLE "nni_ifc_scans"
  ADD COLUMN "watch_key" text,
  ADD COLUMN "watch_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  ADD COLUMN "auto_source_id" uuid,
  ADD COLUMN "auto_key" text;
--> statement-breakpoint
CREATE UNIQUE INDEX "nni_ifc_watch" ON "nni_ifc_scans" ("project_id", "watch_key");
--> statement-breakpoint
CREATE UNIQUE INDEX "nni_ifc_auto" ON "nni_ifc_scans" ("project_id", "auto_key");
