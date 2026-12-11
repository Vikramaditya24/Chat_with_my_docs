BEGIN;

CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS documents_account_created_idx ON documents (account_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS document_versions (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  version_number integer NOT NULL CHECK (version_number > 0),
  filename text NOT NULL,
  pdf_bytes bytea NOT NULL,
  status text NOT NULL CHECK (status IN ('indexing', 'ready', 'empty', 'scanned', 'failed')),
  status_detail text,
  page_count integer CHECK (page_count >= 0),
  chunk_count integer NOT NULL DEFAULT 0 CHECK (chunk_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, version_number)
);

CREATE TABLE IF NOT EXISTS document_chunks (
  id uuid PRIMARY KEY,
  version_id uuid NOT NULL REFERENCES document_versions (id) ON DELETE CASCADE,
  page_number integer NOT NULL CHECK (page_number > 0),
  position integer NOT NULL CHECK (position >= 0),
  text text NOT NULL CHECK (length(text) > 0),
  UNIQUE (version_id, page_number, position)
);

COMMIT;
