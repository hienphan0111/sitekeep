CREATE TABLE nni_supply (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  entries jsonb NOT NULL
);
