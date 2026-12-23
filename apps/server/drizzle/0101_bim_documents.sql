CREATE TABLE nni_bim_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('BEP', 'EIR', 'STANDARD', 'PROTOCOL')),
  version integer NOT NULL CHECK (version > 0),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'approved', 'rejected', 'superseded')),
  title text NOT NULL,
  sections jsonb NOT NULL,
  rules jsonb NOT NULL,
  author_id uuid NOT NULL REFERENCES users(id),
  author_name text NOT NULL,
  editor_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  submitted_by uuid REFERENCES users(id),
  decided_at timestamptz,
  decided_by uuid REFERENCES users(id),
  decision_name text,
  comment text NOT NULL DEFAULT '',
  CHECK ((status = 'draft' AND submitted_at IS NULL AND submitted_by IS NULL)
      OR (status <> 'draft' AND submitted_at IS NOT NULL AND submitted_by IS NOT NULL)),
  CHECK ((status IN ('draft', 'review') AND decided_at IS NULL AND decided_by IS NULL AND decision_name IS NULL)
      OR (status IN ('approved', 'rejected', 'superseded') AND decided_at IS NOT NULL AND decided_by IS NOT NULL AND decision_name IS NOT NULL)),
  CHECK (status <> 'rejected' OR length(trim(comment)) > 0),
  CHECK (status NOT IN ('approved', 'superseded') OR
    (decided_by <> author_id AND decided_by <> submitted_by AND NOT decided_by = ANY(editor_ids)))
);
--> statement-breakpoint
CREATE UNIQUE INDEX nni_bim_documents_version ON nni_bim_documents (project_id, kind, version);
--> statement-breakpoint
CREATE UNIQUE INDEX nni_bim_documents_open ON nni_bim_documents (project_id, kind) WHERE status IN ('draft', 'review');
--> statement-breakpoint
CREATE UNIQUE INDEX nni_bim_documents_active ON nni_bim_documents (project_id, kind) WHERE status = 'approved';
