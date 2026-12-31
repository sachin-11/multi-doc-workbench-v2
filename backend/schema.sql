CREATE TABLE IF NOT EXISTS documents (
  id            TEXT PRIMARY KEY,  -- random UUID; the upload is stored as <id>.<type>
  original_name TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('pdf', 'txt', 'csv')),
  status        TEXT NOT NULL CHECK (status IN ('ready', 'error')),
  error         TEXT,              -- why text extraction failed, when status = 'error'
  text          TEXT,              -- extracted text, when status = 'ready'
  created_at    TEXT NOT NULL      -- ISO 8601, UTC
);

CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents (created_at);

CREATE TABLE IF NOT EXISTS analyses (
  id          TEXT PRIMARY KEY,
  instruction TEXT NOT NULL,
  result_json TEXT NOT NULL,       -- { documentIds, provider, answer, documents }
  created_at  TEXT NOT NULL
);
