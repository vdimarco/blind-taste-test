-- Everyday prompts answered by the team's current pick for that kind of task.
CREATE TABLE asks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  task_type TEXT NOT NULL CHECK (task_type IN ('email', 'code', 'summary', 'analysis', 'brainstorm')),
  prompt TEXT NOT NULL CHECK (char_length(prompt) BETWEEN 1 AND 4000),
  model TEXT NOT NULL,
  basis TEXT NOT NULL CHECK (basis IN ('task', 'team', 'default')),
  status TEXT NOT NULL CHECK (status IN ('done', 'failed')),
  text TEXT,
  error TEXT,
  latency_ms INTEGER,
  input_tokens INTEGER,
  output_tokens INTEGER,
  est_cost_usd NUMERIC(12, 6),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX asks_team_created ON asks (team_id, created_at DESC);
