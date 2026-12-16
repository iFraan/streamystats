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
