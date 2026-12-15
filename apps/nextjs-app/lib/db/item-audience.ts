import "server-only";

import { db } from "@streamystats/database";
import { sql } from "drizzle-orm";

export interface ItemAudienceMember {
  userId: string;
  userName: string;
  similarity: number;
  hasWatched: boolean;
}

const DEFAULT_AUDIENCE_SIZE = 10;

/** Same floor the recommendations use: below it a match is noise. */
const MIN_AUDIENCE_SIMILARITY = 0.05;

/**
 * Users whose taste profile sits closest to an item, best match first. Only
 * users who can open one of the item's libraries are considered.
 */
export async function getItemAudience({
  serverId,
  itemId,
  limit = DEFAULT_AUDIENCE_SIZE,
}: {
  serverId: number;
  itemId: string;
  limit?: number;
}): Promise<ItemAudienceMember[]> {
  // Fetch the item's dimension, accessible libraries, and server user
  // exclusions in one tiny query without transferring the full vector.
  const metaRows = await db.execute<{
    dims: number;
    library_ids: string[];
    excluded_user_ids: string[] | null;
  }>(sql`
    SELECT
      bit_length(i.embedding_bits)::int AS dims,
      ARRAY(
        SELECT DISTINCT lib_id FROM (
          SELECT i.library_id AS lib_id
          UNION ALL
          SELECT il.library_id
          FROM item_libraries il
          WHERE il.server_id = ${serverId} AND il.item_id = i.id
        ) libs
      ) AS library_ids,
      s.excluded_user_ids
    FROM items i
    JOIN servers s ON s.id = i.server_id
    WHERE i.server_id = ${serverId}
      AND i.id = ${itemId}
      AND i.type IN ('Movie', 'Series')
      AND i.embedding_bits IS NOT NULL
    LIMIT 1
  `);

  const meta = metaRows[0];
  if (!meta?.dims) {
    return [];
  }

  const dimsRaw = sql.raw(String(meta.dims));
  const libraryIds = meta.library_ids ?? [];
  const excludedUserIds = meta.excluded_user_ids ?? [];

  const libraryArray = sql`ARRAY[${sql.join(
    libraryIds.map((id) => sql`${id}`),
    sql`, `,
  )}]::text[]`;
  const excludedClause =
    excludedUserIds.length > 0
      ? sql`AND NOT (u.id = ANY(ARRAY[${sql.join(
          excludedUserIds.map((id) => sql`${id}`),
          sql`, `,
        )}]::text[]))`
      : sql``;

  // Ordering directly by the typed `<=>` expression against an InitPlan scalar
  // subquery enables the partial HNSW index (`user_embeddings_embedding_idx`).
  const targetVec = sql`(SELECT embedding::vector(${dimsRaw}) FROM items WHERE server_id = ${serverId} AND id = ${itemId} LIMIT 1)`;

  const rows = await db.execute<{
    userId: string;
    userName: string;
    distance: number;
    hasWatched: boolean;
  }>(sql`
    SELECT
      u.id AS "userId",
      u.name AS "userName",
      (ue.embedding::vector(${dimsRaw})) <=> (${targetVec}) AS distance,
      (
        EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.server_id = ${serverId}
            AND s.user_id = u.id
            AND s.item_id = ${itemId}
        )
        OR EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.server_id = ${serverId}
            AND s.user_id = u.id
            AND s.series_id = ${itemId}
        )
      ) AS "hasWatched"
    FROM user_embeddings ue
    JOIN users u
      ON u.id = ue.user_id
      AND u.server_id = ue.server_id
    WHERE ue.server_id = ${serverId}
      AND vector_dims(ue.embedding) = ${dimsRaw}
      AND u.is_disabled = false
      AND (
        u.is_administrator = true
        OR u.enable_all_folders = true
        OR u.enabled_folders && ${libraryArray}
      )
      ${excludedClause}
    ORDER BY (ue.embedding::vector(${dimsRaw})) <=> (${targetVec}) ASC
    LIMIT ${limit}
  `);

  return rows
    .map((row) => ({
      userId: row.userId,
      userName: row.userName,
      similarity: 1 - Number(row.distance),
      hasWatched: Boolean(row.hasWatched),
    }))
    .filter(
      (member) =>
        Number.isFinite(member.similarity) &&
        member.similarity > MIN_AUDIENCE_SIMILARITY,
    );
}
