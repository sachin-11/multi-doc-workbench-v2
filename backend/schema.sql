CREATE TABLE IF NOT EXISTS documents (
  id            TEXT PRIMARY KEY,  -- random UUID; the upload is stored as <id>.<type>
  original_name TEXT NOT NULL,
  type          TEXT NOT NULL CHECK (type IN ('pdf', 'txt', 'csv')),
  status        TEXT NOT NULL CHECK (status IN ('ready', 'failed')),
  error         TEXT,              -- why parsing failed, when status = 'failed'
  text          TEXT,              -- extracted text, when status = 'ready'
  created_at    TEXT NOT NULL      -- ISO 8601, UTC
);

CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents (created_at);

CREATE TABLE IF NOT EXISTS analyses (
  id          TEXT PRIMARY KEY,
  instruction TEXT NOT NULL,
  result_json TEXT NOT NULL,       -- { documentIds, provider, summary, comparisonTable, discrepancies, missingInformation, extractions }
  created_at  TEXT NOT NULL
);
