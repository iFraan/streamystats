"use server";

import "server-only";

import { db } from "@streamystats/database";
import { type SQL, sql } from "drizzle-orm";
import {
  buildTasteUniverse,
  makeUserPairKey,
  type TasteUniverseData,
} from "@/lib/taste-universe";
import { getStatisticsExclusions } from "./exclusions";
import {
  mapRecommendationCardRow,
  type RecommendationCardItem,
  type RecommendationCardRawRow,
  recommendationCardSqlColumns,
} from "./recommendation-card";
import { isUserAdmin } from "./users";

export interface TasteUniverseRegionItem {
  item: RecommendationCardItem;
  blendSimilarity: number;
  userMatches: Array<{
    userId: string;
    similarity: number;
    hasWatched: boolean;
  }>;
}

/**
 * Load the pairwise user similarity graph and catalog-center distances inside
 * PostgreSQL and project them into 2D coordinates without transferring raw
 * embedding vectors to Node.js.
 */
export async function getTasteUniverse({
  serverId,
}: {
  serverId: number;
}): Promise<TasteUniverseData> {
  const [userRows, pairRows] = await Promise.all([
    db.execute<{
      user_id: string;
      user_name: string;
      item_count: number;
      last_calculated_at: Date | string;
      catalog_similarity: number | null;
    }>(sql`
      WITH valid_profiles AS MATERIALIZED (
        SELECT
          ue.user_id,
          u.name AS user_name,
          ue.item_count,
          ue.last_calculated_at,
          ue.embedding,
          vector_dims(ue.embedding)::int AS dims
        FROM user_embeddings ue
        JOIN users u
          ON u.id = ue.user_id
          AND u.server_id = ue.server_id
        WHERE ue.server_id = ${serverId}
          AND vector_norm(ue.embedding) > 0
      ),
      dominant_dim AS (
        SELECT dims
        FROM valid_profiles
        GROUP BY dims
        ORDER BY COUNT(*) DESC, dims DESC
        LIMIT 1
      )
      SELECT
        vp.user_id,
        vp.user_name,
        vp.item_count,
        vp.last_calculated_at,
        CASE
          WHEN s.catalog_mean IS NOT NULL
            AND s.dimensions = vp.dims
            AND vector_norm(s.catalog_mean) > 0
            THEN (1.0 - (vp.embedding <=> s.catalog_mean))::float8
          ELSE NULL
        END AS catalog_similarity
      FROM valid_profiles vp
      JOIN dominant_dim dd ON dd.dims = vp.dims
      LEFT JOIN server_embedding_stats s ON s.server_id = ${serverId}
      ORDER BY vp.user_name ASC
    `),
    db.execute<{
      left_user_id: string;
      right_user_id: string;
      similarity: number;
    }>(sql`
      WITH valid_profiles AS MATERIALIZED (
        SELECT
          ue.user_id,
          ue.embedding,
          vector_dims(ue.embedding)::int AS dims
        FROM user_embeddings ue
        JOIN users u
          ON u.id = ue.user_id
          AND u.server_id = ue.server_id
        WHERE ue.server_id = ${serverId}
          AND vector_norm(ue.embedding) > 0
      ),
      dominant_dim AS (
        SELECT dims
        FROM valid_profiles
        GROUP BY dims
        ORDER BY COUNT(*) DESC, dims DESC
        LIMIT 1
      )
      SELECT
        u1.user_id AS left_user_id,
        u2.user_id AS right_user_id,
        (1.0 - (u1.embedding <=> u2.embedding))::float8 AS similarity
      FROM valid_profiles u1
      JOIN dominant_dim dd ON dd.dims = u1.dims
      JOIN valid_profiles u2
        ON u1.user_id < u2.user_id
        AND u1.dims = u2.dims
    `),
  ]);

  const users = userRows.map((row) => ({
    userId: row.user_id,
    userName: row.user_name,
    itemCount: Number(row.item_count),
    lastCalculatedAt:
      row.last_calculated_at instanceof Date
        ? row.last_calculated_at
        : new Date(row.last_calculated_at),
    catalogSimilarity:
      row.catalog_similarity !== null &&
      Number.isFinite(Number(row.catalog_similarity))
        ? Number(row.catalog_similarity)
        : null,
  }));

  const pairScores = new Map<string, number>();
  for (const row of pairRows) {
    const sim = Number(row.similarity);
    if (Number.isFinite(sim)) {
      pairScores.set(makeUserPairKey(row.left_user_id, row.right_user_id), sim);
    }
  }

  return buildTasteUniverse({ users, pairScores });
}

/**
 * Find titles sitting closest to a single user's taste vector or the normalized
 * midpoint between two selected users on the 2D Taste Universe map.
 */
export async function getTasteUniverseRegionItems({
  serverId,
  userIds,
  unwatchedOnly = true,
  limit = 6,
}: {
  serverId: number;
  userIds: string[];
  unwatchedOnly?: boolean;
  limit?: number;
}): Promise<TasteUniverseRegionItem[]> {
  const admin = await isUserAdmin();
  if (!admin) {
    return [];
  }

  const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean))).slice(
    0,
    2,
  );
  if (uniqueUserIds.length === 0) {
    return [];
  }

  const safeLimit = Math.max(1, Math.min(20, Math.floor(limit)));
  const userArraySql = sql`ARRAY[${sql.join(
    uniqueUserIds.map((id) => sql`${id}`),
    sql`, `,
  )}]::text[]`;

  const [dimRows, { itemLibraryExclusion }] = await Promise.all([
    db.execute<{ dims: number; user_count: number; has_valid_sum: boolean }>(
      sql`
        SELECT
          vector_dims(embedding)::int AS dims,
          COUNT(*)::int AS user_count,
          (vector_norm(SUM(embedding)) > 1e-10) AS has_valid_sum
        FROM user_embeddings
        WHERE server_id = ${serverId}
          AND user_id = ANY(${userArraySql})
          AND vector_norm(embedding) > 0
        GROUP BY vector_dims(embedding)
        ORDER BY COUNT(*) DESC
        LIMIT 1
      `,
    ),
    getStatisticsExclusions(serverId),
  ]);

  const meta = dimRows[0];
  if (
    !meta ||
    Number(meta.user_count) !== uniqueUserIds.length ||
    !meta.has_valid_sum ||
    !meta.dims
  ) {
    return [];
  }

  const dimsRaw = sql.raw(String(meta.dims));
  const queryVectorSql = sql`(
    SELECT l2_normalize(SUM(embedding))::vector(${dimsRaw})
    FROM user_embeddings
    WHERE server_id = ${serverId}
      AND user_id = ANY(${userArraySql})
      AND vector_dims(embedding) = ${dimsRaw}
  )`;

  const conditions: SQL[] = [
    sql`items.server_id = ${serverId}`,
    sql`items.type IN ('Movie', 'Series')`,
    sql`items.deleted_at IS NULL`,
    sql`items.embedding IS NOT NULL`,
    sql`items.embedding_bits IS NOT NULL`,
    sql`vector_dims(items.embedding) = ${dimsRaw}`,
  ];
  if (itemLibraryExclusion) {
    conditions.push(itemLibraryExclusion);
  }
  if (unwatchedOnly) {
    conditions.push(sql`NOT (items.id = ANY (SELECT id FROM watched_ids))`);
  }
  const whereClause = sql.join(conditions, sql` AND `);

  const candidateRows = await db.execute<
    RecommendationCardRawRow & { blend_similarity: number }
  >(sql`
    WITH watched_ids AS MATERIALIZED (
      SELECT item_id AS id
      FROM sessions
      WHERE server_id = ${serverId}
        AND user_id = ANY(${userArraySql})
        AND item_id IS NOT NULL
      UNION
      SELECT series_id AS id
      FROM sessions
      WHERE server_id = ${serverId}
        AND user_id = ANY(${userArraySql})
        AND series_id IS NOT NULL
    ),
    ranked AS (
      SELECT
        items.id,
        (1.0::float8 - ((items.embedding::vector(${dimsRaw})) <=> (${queryVectorSql}))) AS blend_similarity
      FROM items
      WHERE ${whereClause}
      ORDER BY (items.embedding::vector(${dimsRaw})) <=> (${queryVectorSql}) ASC
      LIMIT ${safeLimit}
    )
    SELECT
      ${recommendationCardSqlColumns("i")},
      r.blend_similarity
    FROM ranked r
    JOIN items i
      ON i.server_id = ${serverId}
      AND i.id = r.id
    ORDER BY r.blend_similarity DESC, i.id ASC
  `);

  if (candidateRows.length === 0) {
    return [];
  }

  const itemIds = candidateRows.map((row) => row.card_id);
  const itemArraySql = sql`ARRAY[${sql.join(
    itemIds.map((id) => sql`${id}`),
    sql`, `,
  )}]::text[]`;

  const matchRows = await db.execute<{
    item_id: string;
    user_id: string;
    similarity: number;
    has_watched: boolean;
  }>(sql`
    SELECT
      i.id AS item_id,
      ue.user_id,
      (1.0::float8 - ((i.embedding::vector(${dimsRaw})) <=> (ue.embedding::vector(${dimsRaw})))) AS similarity,
      (
        EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.server_id = ${serverId}
            AND s.user_id = ue.user_id
            AND s.item_id = i.id
        )
        OR EXISTS (
          SELECT 1 FROM sessions s
          WHERE s.server_id = ${serverId}
            AND s.user_id = ue.user_id
            AND s.series_id = i.id
        )
      ) AS has_watched
    FROM items i
    JOIN user_embeddings ue
      ON ue.server_id = i.server_id
      AND ue.user_id = ANY(${userArraySql})
      AND vector_dims(ue.embedding) = ${dimsRaw}
    WHERE i.server_id = ${serverId}
      AND i.id = ANY(${itemArraySql})
      AND i.embedding IS NOT NULL
      AND vector_dims(i.embedding) = ${dimsRaw}
  `);

  const matchesByItem = new Map<
    string,
    Array<{ userId: string; similarity: number; hasWatched: boolean }>
  >();
  for (const row of matchRows) {
    const existing = matchesByItem.get(row.item_id) ?? [];
    existing.push({
      userId: row.user_id,
      similarity: Number(row.similarity),
      hasWatched: Boolean(row.has_watched),
    });
    matchesByItem.set(row.item_id, existing);
  }

  return candidateRows.map((row) => {
    const matches = matchesByItem.get(row.card_id) ?? [];
    const orderedMatches = uniqueUserIds
      .map((uid) => matches.find((entry) => entry.userId === uid))
      .filter(
        (
          entry,
        ): entry is {
          userId: string;
          similarity: number;
          hasWatched: boolean;
        } => entry !== undefined,
      );

    return {
      item: mapRecommendationCardRow(row),
      blendSimilarity: Number(row.blend_similarity),
      userMatches: orderedMatches,
    };
  });
}
