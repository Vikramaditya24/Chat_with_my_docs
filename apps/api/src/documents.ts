import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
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
  replacement?: { status: "indexing" | "failed"; detail: string | null };
}

async function withDocument<T>(
  accountId: string,
  id: string,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T | undefined> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Stage and publish under the same parent-row lock used by DELETE.
    const parent = await client.query("SELECT id FROM documents WHERE id = $1 AND account_id = $2 FOR UPDATE", [id, accountId]);
    const result = parent.rowCount ? await operation(client) : undefined;
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listDocuments(accountId: string) {
  const result = await pool.query<DocumentSummary>(
    `SELECT d.id, v.id AS "versionId", v.filename, v.page_count AS "pageCount",
            v.chunk_count AS "chunkCount",
            CASE WHEN v.status = 'indexing' AND v.created_at < now() - interval '1 minute'
                 THEN 'failed' ELSE v.status END AS status,
            CASE WHEN v.status = 'indexing' AND v.created_at < now() - interval '1 minute'
                 THEN 'Indexing was interrupted. Upload the PDF again.' ELSE v.status_detail END AS detail,
            CASE WHEN r.id IS NOT NULL THEN jsonb_build_object(
              'status', CASE WHEN r.status = 'indexing' AND r.created_at >= now() - interval '1 minute'
                        THEN 'indexing' ELSE 'failed' END,
              'detail', CASE WHEN r.status = 'indexing' AND r.created_at < now() - interval '1 minute'
                        THEN 'Replacement indexing was interrupted.' ELSE r.status_detail END
            ) END AS replacement
     FROM documents d
     JOIN document_versions v ON v.document_id = d.id AND v.is_current
     LEFT JOIN LATERAL (
       SELECT id, status, status_detail, created_at
       FROM document_versions
       WHERE document_id = d.id AND version_number > v.version_number
       ORDER BY version_number DESC LIMIT 1
     ) r ON true
     WHERE d.account_id = $1
     ORDER BY d.created_at DESC, d.id DESC`,
    [accountId],
  );
  return result.rows.map(({ replacement, ...document }) => replacement ? { ...document, replacement } : document);
}

export async function registerUpload(accountId: string, filename: string, bytes: Buffer) {
  const id = randomUUID();
  const versionId = randomUUID();
  await pool.query(
    `WITH new_document AS (
       INSERT INTO documents (id, account_id) VALUES ($1, $2) RETURNING id
     )
     INSERT INTO document_versions (id, document_id, version_number, filename, pdf_bytes, status, is_current)
     SELECT $3, id, 1, $4, $5, 'indexing', true FROM new_document`,
    [id, accountId, versionId, filename, bytes],
  );
  return { id, versionId };
}

export async function registerReplacement(accountId: string, id: string, filename: string, bytes: Buffer) {
  return withDocument(accountId, id, async (client) => {
    await client.query(
      `UPDATE document_versions SET status = 'failed', status_detail = 'Indexing was interrupted.'
       WHERE document_id = $1 AND status = 'indexing' AND created_at < now() - interval '1 minute'`,
      [id],
    );
    const active = await client.query("SELECT 1 FROM document_versions WHERE document_id = $1 AND status = 'indexing'", [id]);
    if (active.rowCount) return { status: "busy" } as const;

    const versionId = randomUUID();
    await client.query(
      `INSERT INTO document_versions (id, document_id, version_number, filename, pdf_bytes, status)
       SELECT $2, $1, max(version_number) + 1, $3, $4, 'indexing'
       FROM document_versions WHERE document_id = $1`,
      [id, versionId, filename, bytes],
    );
    return { status: "staged", id, versionId } as const;
  });
}

export async function deleteDocument(accountId: string, id: string) {
  const deleted = await pool.query("DELETE FROM documents WHERE id = $1 AND account_id = $2", [id, accountId]);
  return deleted.rowCount === 1;
}

export async function finishUpload(
  accountId: string,
  id: string,
  versionId: string,
  index: PdfIndex,
) {
  const chunks = index.chunks.map(({ id, pageNumber, position, text }) => ({ id, pageNumber, position, text }));
  return withDocument(accountId, id, async (client) => {
    const result = await client.query<DocumentSummary>(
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
    const document = result.rows[0];
    if (document?.status === "ready") {
      await client.query("UPDATE document_versions SET is_current = false WHERE document_id = $1 AND is_current AND id <> $2", [id, versionId]);
      await client.query("UPDATE document_versions SET is_current = true WHERE document_id = $1 AND id = $2", [id, versionId]);
    }
    return document;
  });
}
