CREATE TABLE nni_execution (
  contract_id uuid PRIMARY KEY REFERENCES nni_cost_records(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  data jsonb NOT NULL
);
