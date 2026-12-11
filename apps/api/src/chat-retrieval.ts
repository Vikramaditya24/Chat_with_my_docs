import type { Evidence } from "./answer-service.js";
import type { EmbeddingKind } from "./chat-model.js";
import { pool } from "./db.js";

const batchSize = 24;
const maxBatches = 8;
const topK = 6;

const currentChunks = `SELECT c.id, c.text, c.page_number, c.embedding, c.embedding_model, v.filename
  FROM documents d
  JOIN document_versions v ON v.document_id = d.id AND v.is_current
  JOIN document_chunks c ON c.version_id = v.id
  WHERE d.account_id = $1 AND v.status = 'ready'`;

export async function citationsAreCurrent(accountId: string, chunkIds: string[]) {
  const result = await pool.query(
    `SELECT c.id FROM document_chunks c
     JOIN document_versions v ON v.id = c.version_id AND v.is_current AND v.status = 'ready'
     JOIN documents d ON d.id = v.document_id
     WHERE d.account_id = $1 AND c.id = ANY($2::uuid[])`,
    [accountId, chunkIds],
  );
  return result.rowCount === chunkIds.length;
}

type Embed = (input: string[], signal: AbortSignal, kind: EmbeddingKind) => Promise<number[][]>;

export function createChatRetrieval(embed: Embed, embeddingKey: string) {
  return async function retrieve(accountId: string, question: string): Promise<Evidence[]> {
    const signal = AbortSignal.timeout(50_000);
    const [query] = await embed([question], signal, "query");
    for (let batch = 0; batch < maxBatches; batch++) {
      signal.throwIfAborted();
      const missing = await pool.query<{ id: string; text: string }>(
        `WITH current_chunks AS (${currentChunks})
         SELECT id, left(text, 2000) AS text FROM current_chunks
         WHERE embedding IS NULL OR embedding_model IS DISTINCT FROM $2
         ORDER BY id LIMIT $3`,
        [accountId, embeddingKey, batchSize],
      );
      if (missing.rows.length === 0) break;

      const vectors = await embed(missing.rows.map((row) => row.text), signal, "document");
      const entries = missing.rows.map(({ id }, index) => ({ id, vector: JSON.stringify(vectors[index]) }));
      await pool.query(
        `WITH current_chunks AS (${currentChunks})
         UPDATE document_chunks c SET embedding = data.vector::vector, embedding_model = $2
         FROM jsonb_to_recordset($3::jsonb) AS data(id uuid, vector text)
         JOIN current_chunks eligible ON eligible.id = data.id
         WHERE c.id = data.id AND (c.embedding IS NULL OR c.embedding_model IS DISTINCT FROM $2)`,
        [accountId, embeddingKey, JSON.stringify(entries)],
      );
      if (missing.rows.length < batchSize) break;
    }

    signal.throwIfAborted();
    const result = await pool.query<{ pending: boolean; evidence: Evidence[] }>(
      `WITH current_chunks AS MATERIALIZED (${currentChunks}),
       ranked AS (
         SELECT id AS "chunkId", filename, page_number AS "pageNumber", left(text, 2000) AS excerpt,
                embedding <=> $3::vector AS distance
         FROM current_chunks WHERE embedding IS NOT NULL AND embedding_model = $2
         ORDER BY distance, id LIMIT $4
       )
       SELECT EXISTS (SELECT 1 FROM current_chunks
                      WHERE embedding IS NULL OR embedding_model IS DISTINCT FROM $2) AS pending,
              COALESCE((SELECT jsonb_agg(to_jsonb(ranked) - 'distance' ORDER BY distance, "chunkId")
                        FROM ranked), '[]'::jsonb) AS evidence`,
      [accountId, embeddingKey, JSON.stringify(query), topK],
    );
    const { pending, evidence } = result.rows[0];
    if (pending) throw new Error("Current chunks still need embeddings.");
    return evidence;
  };
}
