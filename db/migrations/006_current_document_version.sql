BEGIN;

ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS is_current boolean NOT NULL DEFAULT false;

WITH existing AS (
  SELECT DISTINCT ON (document_id) id
  FROM document_versions
  WHERE NOT EXISTS (
    SELECT 1 FROM document_versions published
    WHERE published.document_id = document_versions.document_id AND published.is_current
  )
  ORDER BY document_id, version_number DESC
)
UPDATE document_versions v SET is_current = true
FROM existing WHERE v.id = existing.id;

CREATE UNIQUE INDEX IF NOT EXISTS document_versions_one_current
  ON document_versions (document_id) WHERE is_current;

COMMIT;
