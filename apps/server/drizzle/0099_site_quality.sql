CREATE TABLE nni_site_quality (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  editors jsonb NOT NULL,
  entries jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE nni_site_photos (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  data text NOT NULL
);
