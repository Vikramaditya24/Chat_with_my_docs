BEGIN;

ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS embedding_model text;
UPDATE document_chunks
SET embedding_model = 'openai:text-embedding-3-small:512'
WHERE embedding IS NOT NULL AND embedding_model IS NULL;

COMMIT;
