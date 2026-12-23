-- No row means unlimited. Keep this system-admin policy separate from project
-- settings, which project administrators can edit, copy and import.
CREATE TABLE nni_project_storage_limits (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  limit_bytes bigint NOT NULL CHECK (limit_bytes BETWEEN 1 AND 9007199254740991)
);
--> statement-breakpoint
CREATE INDEX files_project_retained_idx ON files (project_id);
--> statement-breakpoint
-- Every writer goes through file_versions, including review copies, document
-- imports and generated PDFs. Account for each logical version, even when a
-- copy refers to the same storage key. Soft deletion does not free capacity.
CREATE FUNCTION nni_enforce_storage_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  pid uuid;
  cap bigint;
  previous_id uuid;
  used numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.file_id = NEW.file_id AND NEW.size <= OLD.size THEN RETURN NEW; END IF;
    previous_id := OLD.id;
  END IF;

  -- The same lock as the admin route, including when setting the first limit.
  -- Keep the aggregation in a separate statement after the lock so that it
  -- sees the preceding writer's commit under READ COMMITTED.
  SELECT p.id INTO pid FROM projects p JOIN files f ON f.project_id = p.id
    WHERE f.id = NEW.file_id FOR NO KEY UPDATE OF p;
  SELECT limit_bytes INTO cap FROM nni_project_storage_limits WHERE project_id = pid;
  IF cap IS NULL THEN RETURN NEW; END IF;

  SELECT coalesce(sum(v.size), 0) INTO used
    FROM files f JOIN file_versions v ON v.file_id = f.id
    WHERE f.project_id = pid AND v.id IS DISTINCT FROM previous_id;
  IF used + NEW.size > cap THEN
    RAISE EXCEPTION 'Project storage limit exceeded' USING ERRCODE = 'NQ001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER nni_storage_limit BEFORE INSERT OR UPDATE OF size, file_id ON file_versions
  FOR EACH ROW EXECUTE FUNCTION nni_enforce_storage_limit();
