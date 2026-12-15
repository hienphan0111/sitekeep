-- Live report refresh (0020_report_stamps) for the markup and issue counts and the markups dataset (#355):
-- markups bump the "files" scope of their version's project, issue links the "issues" scope.
CREATE OR REPLACE FUNCTION report_stamp_bump_markups() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rel text := CASE WHEN TG_OP = 'DELETE' THEN 'report_old_rows' ELSE 'report_new_rows' END;
BEGIN
  EXECUTE format(
    'INSERT INTO report_change_stamps AS s (project_id, scope, counter, changed_at) '
    'SELECT DISTINCT f.project_id, %L, 1, now() FROM %I r JOIN file_versions v ON v.id = r.version_id JOIN files f ON f.id = v.file_id '
    'ON CONFLICT (project_id, scope) DO UPDATE SET counter = s.counter + 1, changed_at = now()',
    'files', rel);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER report_stamp_insert AFTER INSERT ON "file_markups" REFERENCING NEW TABLE AS report_new_rows FOR EACH STATEMENT EXECUTE FUNCTION report_stamp_bump_markups();
--> statement-breakpoint
CREATE TRIGGER report_stamp_update AFTER UPDATE ON "file_markups" REFERENCING NEW TABLE AS report_new_rows FOR EACH STATEMENT EXECUTE FUNCTION report_stamp_bump_markups();
--> statement-breakpoint
CREATE TRIGGER report_stamp_delete AFTER DELETE ON "file_markups" REFERENCING OLD TABLE AS report_old_rows FOR EACH STATEMENT EXECUTE FUNCTION report_stamp_bump_markups();
--> statement-breakpoint
CREATE TRIGGER report_stamp_insert AFTER INSERT ON "issue_links" REFERENCING NEW TABLE AS report_new_rows FOR EACH STATEMENT EXECUTE FUNCTION report_stamp_bump('issues', 'issues', 'issue_id');
--> statement-breakpoint
CREATE TRIGGER report_stamp_update AFTER UPDATE ON "issue_links" REFERENCING NEW TABLE AS report_new_rows FOR EACH STATEMENT EXECUTE FUNCTION report_stamp_bump('issues', 'issues', 'issue_id');
--> statement-breakpoint
CREATE TRIGGER report_stamp_delete AFTER DELETE ON "issue_links" REFERENCING OLD TABLE AS report_old_rows FOR EACH STATEMENT EXECUTE FUNCTION report_stamp_bump('issues', 'issues', 'issue_id');
