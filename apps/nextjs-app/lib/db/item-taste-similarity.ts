"use server";

import { db } from "@streamystats/database";
import { sql } from "drizzle-orm";

export async function getItemTasteSimilarity({
  serverId,
  userId,
  itemId,
}: {
  serverId: number;
  userId: string;
  itemId: string;
}): Promise<number | null> {
  const rows = await db.execute<{ similarity: number }>(sql`
    SELECT (1.0 - (i.embedding <=> ue.embedding))::float8 AS similarity
    FROM user_embeddings ue
    JOIN items i
      ON i.server_id = ue.server_id
      AND i.id = ${itemId}
    WHERE ue.server_id = ${serverId}
      AND ue.user_id = ${userId}
      AND i.deleted_at IS NULL
      AND i.embedding_bits IS NOT NULL
      AND vector_norm(ue.embedding) > 0
      AND bit_length(i.embedding_bits) = vector_dims(ue.embedding)
    LIMIT 1
  `);

  const similarity = rows[0]?.similarity;
  return typeof similarity === "number" && Number.isFinite(similarity)
    ? similarity
    : null;
}

/**
 * Batch-compute raw taste similarity against one user's stored embedding for a
 * small list of item IDs (e.g., a recently-added page) without scanning the catalog.
 */
export async function getItemTasteSimilarities({
  serverId,
  userId,
  itemIds,
}: {
  serverId: number;
  userId: string;
  itemIds: string[];
}): Promise<Map<string, number>> {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return new Map();
  }

  const itemArraySql = sql`ARRAY[${sql.join(
    uniqueIds.map((id) => sql`${id}`),
    sql`, `,
  )}]::text[]`;

  const rows = await db.execute<{ item_id: string; similarity: number }>(sql`
    SELECT
      i.id AS item_id,
      (1.0 - (i.embedding <=> ue.embedding))::float8 AS similarity
    FROM user_embeddings ue
    JOIN items i
      ON i.server_id = ue.server_id
      AND i.id = ANY(${itemArraySql})
    WHERE ue.server_id = ${serverId}
      AND ue.user_id = ${userId}
      AND i.deleted_at IS NULL
      AND i.embedding_bits IS NOT NULL
      AND vector_norm(ue.embedding) > 0
      AND bit_length(i.embedding_bits) = vector_dims(ue.embedding)
  `);

  const map = new Map<string, number>();
  for (const row of rows) {
    const similarity = Number(row.similarity);
    if (Number.isFinite(similarity)) {
      map.set(row.item_id, similarity);
    }
  }
  return map;
}
