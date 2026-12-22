CREATE TABLE nni_price_events (
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  price_id uuid NOT NULL,
  event text NOT NULL,
  price jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,revision,price_id)
);
--> statement-breakpoint
INSERT INTO nni_price_events(project_id,revision,price_id,event,price)
  SELECT b.project_id,b.revision,(v->>'id')::uuid,'added',v
  FROM nni_estimate_books b CROSS JOIN LATERAL jsonb_array_elements(b.data->'prices') v;
--> statement-breakpoint
CREATE TABLE nni_cost_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  number integer NOT NULL,
  parent_id uuid,
  book_revision integer NOT NULL,
  revision integer NOT NULL,
  stage text NOT NULL,
  title text NOT NULL,
  total bigint NOT NULL,
  content jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  finalized_at timestamptz,
  finalized_by text
);
--> statement-breakpoint
CREATE UNIQUE INDEX nni_cost_number ON nni_cost_records(project_id,number);
