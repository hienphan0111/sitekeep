CREATE TABLE "nni_boq_books" (
  "project_id" uuid PRIMARY KEY REFERENCES "projects"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "rates" jsonb NOT NULL,
  "rules" jsonb NOT NULL,
  "readers" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nni_boq_models" (
  "file_id" uuid PRIMARY KEY REFERENCES "files"("id") ON DELETE CASCADE,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "overrides" jsonb NOT NULL,
  "budget" bigint
);
--> statement-breakpoint
CREATE INDEX "nni_boq_project" ON "nni_boq_models" ("project_id");
--> statement-breakpoint
CREATE TABLE "nni_boq_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "change_id" uuid NOT NULL REFERENCES "nni_design_changes"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "snapshot" jsonb NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX "nni_boq_link_revision" ON "nni_boq_links" ("change_id", "revision");
--> statement-breakpoint
CREATE FUNCTION nni_boq_revoke_reader() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Serialize with saveBook, including initial creation of a project's price book.
  PERFORM 1 FROM projects WHERE id = OLD.project_id FOR NO KEY UPDATE;
  UPDATE nni_boq_books
  SET readers = readers - OLD.user_id::text, revision = revision + 1
  WHERE project_id = OLD.project_id AND readers ? OLD.user_id::text;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER nni_boq_member_removed AFTER DELETE ON project_members
  FOR EACH ROW EXECUTE FUNCTION nni_boq_revoke_reader();
