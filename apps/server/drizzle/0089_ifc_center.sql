ALTER TABLE "nni_ifc_scans" ADD COLUMN "matrix" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
CREATE TABLE "nni_ifc_decisions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "scan_id" uuid NOT NULL REFERENCES "nni_ifc_scans"("id") ON DELETE CASCADE,
  "pair_index" integer NOT NULL,
  "revision" integer NOT NULL,
  "status" text NOT NULL,
  "reason" text NOT NULL,
  "author_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nni_ifc_decision_revision" ON "nni_ifc_decisions" ("scan_id","pair_index","revision");
