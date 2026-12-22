CREATE TABLE "nni_estimate_books" (
  "project_id" uuid PRIMARY KEY REFERENCES "projects"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL DEFAULT 0,
  "editors" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "quote_folder_id" uuid REFERENCES "folders"("id") ON DELETE SET NULL,
  "data" jsonb NOT NULL DEFAULT '{"prices":[],"groups":[],"works":[]}'::jsonb
);
--> statement-breakpoint
CREATE TABLE "nni_model_timelines" (
  "version_id" uuid PRIMARY KEY REFERENCES "file_versions"("id") ON DELETE CASCADE,
  "revision" integer NOT NULL,
  "as_of" text NOT NULL,
  "tasks" jsonb NOT NULL
);
--> statement-breakpoint
CREATE FUNCTION nni_estimate_revoke_editor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM projects WHERE id = OLD.project_id FOR NO KEY UPDATE;
  UPDATE nni_estimate_books
  SET editors = editors - OLD.user_id::text, revision = revision + 1
  WHERE project_id = OLD.project_id AND editors ? OLD.user_id::text;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER nni_estimate_member_removed AFTER DELETE ON project_members
  FOR EACH ROW EXECUTE FUNCTION nni_estimate_revoke_editor();
