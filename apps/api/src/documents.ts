import { randomUUID } from "node:crypto";
import { pool } from "./db.js";
import type { PdfIndex } from "./pdf-types.js";

interface DocumentSummary {
  id: string;
  versionId: string;
  filename: string;
  status: "indexing" | PdfIndex["status"];
  detail: string | null;
  pageCount: number | null;
  chunkCount: number;
}

export async function listDocuments(accountId: string) {
  const result = await pool.query<DocumentSummary>(
    `SELECT d.id, v.id AS "versionId", v.filename, v.page_count AS "pageCount",
            v.chunk_count AS "chunkCount",
            CASE WHEN v.status = 'indexing' AND v.created_at < now() - interval '1 minute'
                 THEN 'failed' ELSE v.status END AS status,
            CASE WHEN v.status = 'indexing' AND v.created_at < now() - interval '1 minute'
                 THEN 'Indexing was interrupted. Upload the PDF again.' ELSE v.status_detail END AS detail
     FROM documents d
     CROSS JOIN LATERAL (
       SELECT id, filename, status, status_detail, page_count, chunk_count, created_at
       FROM document_versions WHERE document_id = d.id
       ORDER BY version_number DESC LIMIT 1
     ) v
     WHERE d.account_id = $1
     ORDER BY d.created_at DESC, d.id DESC`,
    [accountId],
  );
  return result.rows;
}

export async function registerUpload(accountId: string, filename: string, bytes: Buffer) {
  const id = randomUUID();
  const versionId = randomUUID();
  await pool.query(
    `WITH new_document AS (
       INSERT INTO documents (id, account_id) VALUES ($1, $2) RETURNING id
     )
     INSERT INTO document_versions (id, document_id, version_number, filename, pdf_bytes, status)
     SELECT $3, id, 1, $4, $5, 'indexing' FROM new_document`,
    [id, accountId, versionId, filename, bytes],
  );
  return { id, versionId };
}

export async function finishUpload(
  accountId: string,
  id: string,
  versionId: string,
  index: PdfIndex,
) {
  const chunks = index.chunks.map(({ id, pageNumber, position, text }) => ({ id, pageNumber, position, text }));
  const result = await pool.query<DocumentSummary>(
    `WITH updated AS (
       UPDATE document_versions v
       SET status = $4, status_detail = $5, page_count = $6, chunk_count = $7
       FROM documents d
       WHERE d.id = $2 AND d.account_id = $1 AND v.document_id = d.id
         AND v.id = $3 AND v.status = 'indexing'
       RETURNING v.document_id AS id, v.id AS "versionId", v.filename, v.status,
                 v.status_detail AS detail, v.page_count AS "pageCount", v.chunk_count AS "chunkCount"
     ), inserted AS (
       INSERT INTO document_chunks (id, version_id, page_number, position, text)
       SELECT c.id, u."versionId", c."pageNumber", c.position, c.text
       FROM updated u CROSS JOIN jsonb_to_recordset($8::jsonb)
         AS c(id uuid, "pageNumber" integer, position integer, text text)
       RETURNING id
     )
     SELECT * FROM updated`,
    [accountId, id, versionId, index.status, index.detail, index.pageCount, chunks.length, JSON.stringify(chunks)],
  );
  return result.rows[0];
}
