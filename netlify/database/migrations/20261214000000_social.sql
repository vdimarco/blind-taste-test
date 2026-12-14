-- Daily blind taste, friend challenges and guess-the-model.
-- private: only its owner can see it. shared: anyone with the link. daily: the one shared prompt of the day.
ALTER TABLE rounds ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private'
  CHECK (visibility IN ('private', 'shared', 'daily'));
ALTER TABLE rounds ADD COLUMN day DATE UNIQUE;

-- Before the reveal a taster can guess which maker wrote each answer: {"A": "OpenAI", ...}
ALTER TABLE votes ADD COLUMN guesses JSONB;
ALTER TABLE votes ADD COLUMN guess_right INTEGER;
ALTER TABLE votes ADD COLUMN guess_total INTEGER;
