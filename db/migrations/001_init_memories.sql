-- ULTRON Persistent Memory Schema (PostgreSQL)
-- Safe, idempotent migration 001

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     TEXT PRIMARY KEY,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS memories (
  id               UUID PRIMARY KEY,
  user_id          TEXT NOT NULL,
  category         TEXT NOT NULL CHECK (
                     category IN ('preference', 'fact', 'project', 'workflow')
                   ),
  content          TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
  tags             TEXT[] NOT NULL DEFAULT '{}',
  importance       SMALLINT NOT NULL DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  approved_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_accessed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_memories_user_updated
  ON memories (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_memories_user_importance
  ON memories (user_id, importance DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_memories_user_fts
  ON memories USING GIN (to_tsvector('english', content));
