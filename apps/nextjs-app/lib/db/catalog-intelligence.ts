"use server";

import "server-only";

import { db } from "@streamystats/database";
import { type SQL, sql } from "drizzle-orm";
import {
  buildGenreGapSummary,
  type CatalogIntelligenceType,
  type GenreGapEntry,
  INTERESTED_USER_MIN_SIMILARITY,
} from "@/lib/catalog-intelligence";
import { getStatisticsExclusions } from "./exclusions";
import {
  mapRecommendationCardRow,
  type RecommendationCardItem,
  type RecommendationCardRawRow,
  recommendationCardSqlColumns,
} from "./recommendation-card";

export interface HiddenGemItem {
  item: RecommendationCardItem;
  avgSimilarity: number;
  bestSimilarity: number;
  interestedUserCount: number;
  accessibleUserCount: number;
  topUserId: string | null;
  topUserName: string | null;
}

export interface DeadWeightItem {
  item: RecommendationCardItem;
  maxSimilarity: number;
  avgSimilarity: number;
  bestUserName: string | null;
  dateCreated: string | null;
  sizeBytes: number | null;
}

export interface AudienceGapItem {
  item: RecommendationCardItem;
  gapScore: number;
  isWatched: boolean;
}

export interface AudienceGapSummary {
  alignment: number | null;
  cravedGenres: GenreGapEntry[];
  oversuppliedGenres: GenreGapEntry[];
  cravedItems: AudienceGapItem[];
  oversuppliedItems: AudienceGapItem[];
}

export interface CatalogIntelligenceResult {
  status: "ready" | "missing-profiles" | "no-embedded-items";
  activeUserCount: number;
  embeddedCatalogCount: number;
  unwatchedEmbeddedCount: number;
  hiddenGems: HiddenGemItem[];
  deadWeight: DeadWeightItem[];
  totalDeadWeightBytes: number;
  audienceGap: AudienceGapSummary;
}

function emptyAudienceGap(): AudienceGapSummary {
  return {
    alignment: null,
    cravedGenres: [],
    oversuppliedGenres: [],
    cravedItems: [],
    oversuppliedItems: [],
  };
}

export async function getCatalogIntelligence({
  serverId,
  itemType = "all",
  limit = 24,
}: {
  serverId: number;
  itemType?: CatalogIntelligenceType;
  limit?: number;
}): Promise<CatalogIntelligenceResult> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const { excludedUserIds, itemLibraryExclusion } =
    await getStatisticsExclusions(serverId);

  const excludedUsersClause =
    excludedUserIds.length > 0
      ? sql`AND NOT (u.id = ANY(ARRAY[${sql.join(
          excludedUserIds.map((id) => sql`${id}`),
          sql`, `,
        )}]::text[]))`
      : sql``;

  // 1. Find dominant embedding dimension and count of active profiled users.
  const profileMetaRows = await db.execute<{
    dims: number;
    user_count: number;
    has_valid_audience: boolean;
  }>(sql`
    SELECT
      vector_dims(ue.embedding)::int AS dims,
      COUNT(*)::int AS user_count,
      (vector_norm(AVG(ue.embedding)) > 1e-10) AS has_valid_audience
    FROM user_embeddings ue
    JOIN users u
      ON u.id = ue.user_id
      AND u.server_id = ue.server_id
    WHERE ue.server_id = ${serverId}
      AND u.is_disabled = false
      AND vector_norm(ue.embedding) > 0
      ${excludedUsersClause}
    GROUP BY vector_dims(ue.embedding)
    ORDER BY COUNT(*) DESC, vector_dims(ue.embedding) DESC
    LIMIT 1
  `);

  const profileMeta = profileMetaRows[0];
  if (!profileMeta || Number(profileMeta.user_count) === 0) {
    return {
      status: "missing-profiles",
      activeUserCount: 0,
      embeddedCatalogCount: 0,
      unwatchedEmbeddedCount: 0,
      hiddenGems: [],
      deadWeight: [],
      totalDeadWeightBytes: 0,
      audienceGap: emptyAudienceGap(),
    };
  }

  const dims = Number(profileMeta.dims);
  const dimsRaw = sql.raw(String(dims));
  const activeUserCount = Number(profileMeta.user_count);
  const hasValidAudience = Boolean(profileMeta.has_valid_audience);

  const typeFilter =
    itemType === "all"
      ? sql`items.type IN ('Movie', 'Series')`
      : sql`items.type = ${itemType}`;

  const baseItemConditions: SQL[] = [
    sql`items.server_id = ${serverId}`,
    typeFilter,
    sql`items.deleted_at IS NULL`,
    sql`items.embedding IS NOT NULL`,
    sql`items.embedding_bits IS NOT NULL`,
    sql`vector_dims(items.embedding) = ${dimsRaw}`,
  ];
  if (itemLibraryExclusion) {
    baseItemConditions.push(itemLibraryExclusion);
  }
  const baseItemWhere = sql.join(baseItemConditions, sql` AND `);

  const watchedIdsCte = sql`
    SELECT DISTINCT item_id AS id
    FROM sessions
    WHERE server_id = ${serverId}
      AND item_id IS NOT NULL
    UNION
    SELECT DISTINCT series_id AS id
    FROM sessions
    WHERE server_id = ${serverId}
      AND series_id IS NOT NULL
  `;

  const activeUsersCte = sql`
    SELECT
      u.id AS user_id,
      u.name AS user_name,
      u.is_administrator,
      u.enable_all_folders,
      COALESCE(u.enabled_folders, ARRAY[]::text[]) AS enabled_folders,
      ue.embedding::vector(${dimsRaw}) AS embedding
    FROM user_embeddings ue
    JOIN users u
      ON u.id = ue.user_id
      AND u.server_id = ue.server_id
    WHERE ue.server_id = ${serverId}
      AND u.is_disabled = false
      AND vector_norm(ue.embedding) > 0
      AND vector_dims(ue.embedding) = ${dimsRaw}
      ${excludedUsersClause}
  `;

  const userCanAccessItem = (itemAlias: string, userAlias: string) => {
    const i = sql.raw(itemAlias);
    const u = sql.raw(userAlias);
    return sql`(
      ${u}.is_administrator = true
      OR ${u}.enable_all_folders = true
      OR ${i}.library_id = ANY(${u}.enabled_folders)
      OR EXISTS (
        SELECT 1
        FROM item_libraries il
        WHERE il.server_id = ${serverId}
          AND il.item_id = ${i}.id
          AND il.library_id = ANY(${u}.enabled_folders)
      )
    )`;
  };

  // 2. Catalog embedded & unwatched counts.
  const countRows = await db.execute<{
    embedded_count: number;
    unwatched_count: number;
  }>(sql`
    WITH watched_ids AS MATERIALIZED (
      ${watchedIdsCte}
    )
    SELECT
      COUNT(*)::int AS embedded_count,
      COUNT(*) FILTER (WHERE NOT (items.id = ANY (SELECT id FROM watched_ids)))::int AS unwatched_count
    FROM items
    WHERE ${baseItemWhere}
  `);

  const embeddedCatalogCount = Number(countRows[0]?.embedded_count ?? 0);
  const unwatchedEmbeddedCount = Number(countRows[0]?.unwatched_count ?? 0);

  if (embeddedCatalogCount === 0) {
    return {
      status: "no-embedded-items",
      activeUserCount,
      embeddedCatalogCount: 0,
      unwatchedEmbeddedCount: 0,
      hiddenGems: [],
      deadWeight: [],
      totalDeadWeightBytes: 0,
      audienceGap: emptyAudienceGap(),
    };
  }

  const gemShortlistLimit = Math.max(safeLimit * 8, 160);
  const gapSampleSize = 40;
  const gapDisplayLimit = 10;

  // 3. Run Hidden Gems, Dead Weight, and Library vs. Audience Gap queries in parallel.
  const [gemRows, deadWeightRows, gapMetaRows, catalogGenreRows] =
    await Promise.all([
      hasValidAudience
        ? db.execute<
            RecommendationCardRawRow & {
              avg_similarity: number;
              best_similarity: number;
              interested_user_count: number;
              accessible_user_count: number;
              top_user_id: string | null;
              top_user_name: string | null;
            }
          >(sql`
            WITH watched_ids AS MATERIALIZED (
              ${watchedIdsCte}
            ),
            active_users AS MATERIALIZED (
              ${activeUsersCte}
            ),
            audience_vec AS MATERIALIZED (
              SELECT l2_normalize(AVG(embedding))::vector(${dimsRaw}) AS vec
              FROM active_users
            ),
            shortlist AS MATERIALIZED (
              SELECT
                items.id,
                items.library_id,
                items.embedding::vector(${dimsRaw}) AS embedding
              FROM items
              WHERE ${baseItemWhere}
                AND NOT (items.id = ANY (SELECT id FROM watched_ids))
              ORDER BY (items.embedding::vector(${dimsRaw})) <=> (SELECT vec FROM audience_vec) ASC
              LIMIT ${gemShortlistLimit}
            ),
            scored AS (
              SELECT
                s.id,
                AVG(1.0::float8 - (s.embedding <=> au.embedding))::float8 AS avg_similarity,
                MAX(1.0::float8 - (s.embedding <=> au.embedding))::float8 AS best_similarity,
                COUNT(*) FILTER (
                  WHERE (1.0::float8 - (s.embedding <=> au.embedding)) >= ${INTERESTED_USER_MIN_SIMILARITY}::float8
                )::int AS interested_user_count,
                COUNT(*)::int AS accessible_user_count,
                (ARRAY_AGG(au.user_id ORDER BY (s.embedding <=> au.embedding) ASC))[1] AS top_user_id,
                (ARRAY_AGG(au.user_name ORDER BY (s.embedding <=> au.embedding) ASC))[1] AS top_user_name
              FROM shortlist s
              JOIN active_users au ON ${userCanAccessItem("s", "au")}
              GROUP BY s.id
            ),
            top_gems AS (
              SELECT *
              FROM scored
              WHERE best_similarity > 0.05
              ORDER BY interested_user_count DESC, avg_similarity DESC, best_similarity DESC, id ASC
              LIMIT ${safeLimit}
            )
            SELECT
              ${recommendationCardSqlColumns("i")},
              g.avg_similarity,
              g.best_similarity,
              g.interested_user_count,
              g.accessible_user_count,
              g.top_user_id,
              g.top_user_name
            FROM top_gems g
            JOIN items i
              ON i.server_id = ${serverId}
              AND i.id = g.id
            ORDER BY g.interested_user_count DESC, g.avg_similarity DESC, g.best_similarity DESC, i.id ASC
          `)
        : Promise.resolve([]),

      db.execute<
        RecommendationCardRawRow & {
          max_similarity: number;
          avg_similarity: number;
          best_user_name: string | null;
          date_created: Date | string | null;
          size_bytes: string | number | null;
        }
      >(sql`
        WITH watched_ids AS MATERIALIZED (
          ${watchedIdsCte}
        ),
        active_users AS MATERIALIZED (
          ${activeUsersCte}
        ),
        unwatched AS (
          SELECT
            items.id,
            items.type,
            items.library_id,
            items.date_created,
            items.embedding::vector(${dimsRaw}) AS embedding
          FROM items
          WHERE ${baseItemWhere}
            AND NOT (items.id = ANY (SELECT id FROM watched_ids))
        ),
        scored AS (
          SELECT
            u.id,
            u.type,
            u.date_created,
            MAX(1.0::float8 - (u.embedding <=> au.embedding))::float8 AS max_similarity,
            AVG(1.0::float8 - (u.embedding <=> au.embedding))::float8 AS avg_similarity,
            (ARRAY_AGG(au.user_name ORDER BY (u.embedding <=> au.embedding) ASC))[1] AS best_user_name
          FROM unwatched u
          JOIN active_users au ON ${userCanAccessItem("u", "au")}
          GROUP BY u.id, u.type, u.date_created
        ),
        worst AS (
          SELECT *
          FROM scored
          ORDER BY max_similarity ASC, date_created ASC NULLS FIRST, id ASC
          LIMIT ${safeLimit}
        ),
        sizes AS (
          SELECT
            w.id,
            CASE
              WHEN w.type = 'Movie' THEN (
                SELECT COALESCE(SUM(ms.size), 0)::bigint
                FROM media_sources ms
                WHERE ms.server_id = ${serverId}
                  AND ms.item_id = w.id
              )
              ELSE (
                SELECT COALESCE(SUM(ms.size), 0)::bigint
                FROM items ep
                JOIN media_sources ms
                  ON ms.server_id = ep.server_id
                  AND ms.item_id = ep.id
                WHERE ep.server_id = ${serverId}
                  AND ep.series_id = w.id
                  AND ep.type = 'Episode'
                  AND ep.deleted_at IS NULL
              )
            END AS size_bytes
          FROM worst w
        )
        SELECT
          ${recommendationCardSqlColumns("i")},
          w.max_similarity,
          w.avg_similarity,
          w.best_user_name,
          w.date_created,
          NULLIF(sz.size_bytes, 0) AS size_bytes
        FROM worst w
        JOIN items i
          ON i.server_id = ${serverId}
          AND i.id = w.id
        LEFT JOIN sizes sz ON sz.id = w.id
        ORDER BY w.max_similarity ASC, w.date_created ASC NULLS FIRST, i.id ASC
      `),

      hasValidAudience
        ? db.execute<{
            alignment: number | null;
            diff_norm: number | null;
          }>(sql`
            WITH active_users AS MATERIALIZED (
              ${activeUsersCte}
            ),
            audience_vec AS (
              SELECT l2_normalize(AVG(embedding))::vector(${dimsRaw}) AS vec
              FROM active_users
            ),
            catalog_raw AS (
              SELECT COALESCE(
                (
                  SELECT s.catalog_mean::vector(${dimsRaw})
                  FROM server_embedding_stats s
                  WHERE s.server_id = ${serverId}
                    AND s.dimensions = ${dimsRaw}
                    AND vector_norm(s.catalog_mean) > 0
                  LIMIT 1
                ),
                (
                  SELECT AVG(items.embedding)::vector(${dimsRaw})
                  FROM items
                  WHERE ${baseItemWhere}
                )
              ) AS raw_vec
            ),
            catalog_vec AS (
              SELECT
                CASE
                  WHEN raw_vec IS NOT NULL AND vector_norm(raw_vec) > 1e-10
                    THEN l2_normalize(raw_vec)::vector(${dimsRaw})
                END AS vec
              FROM catalog_raw
            )
            SELECT
              CASE
                WHEN a.vec IS NOT NULL AND c.vec IS NOT NULL
                  THEN (1.0::float8 - (a.vec <=> c.vec))::float8
              END AS alignment,
              CASE
                WHEN a.vec IS NOT NULL AND c.vec IS NOT NULL
                  THEN vector_norm(a.vec - c.vec)::float8
              END AS diff_norm
            FROM audience_vec a
            CROSS JOIN catalog_vec c
          `)
        : Promise.resolve([]),

      db.execute<{ genre: string; cnt: number }>(sql`
        SELECT
          g AS genre,
          COUNT(*)::int AS cnt
        FROM items
        CROSS JOIN LATERAL UNNEST(COALESCE(items.genres, ARRAY[]::text[])) AS g
        WHERE ${baseItemWhere}
        GROUP BY g
      `),
    ]);

  const gapMeta = gapMetaRows[0];
  const alignment =
    gapMeta?.alignment !== null &&
    gapMeta?.alignment !== undefined &&
    Number.isFinite(Number(gapMeta.alignment))
      ? Number(gapMeta.alignment)
      : null;
  const hasGapDirection =
    gapMeta?.diff_norm !== null &&
    gapMeta?.diff_norm !== undefined &&
    Number(gapMeta.diff_norm) > 1e-6;

  let cravedRows: Array<
    RecommendationCardRawRow & { gap_score: number; is_watched: boolean }
  > = [];
  let oversuppliedRows: Array<
    RecommendationCardRawRow & { gap_score: number; is_watched: boolean }
  > = [];

  if (hasGapDirection) {
    const gapDirectionCtes = sql`
      WITH watched_ids AS MATERIALIZED (
        ${watchedIdsCte}
      ),
      active_users AS MATERIALIZED (
        ${activeUsersCte}
      ),
      audience_vec AS MATERIALIZED (
        SELECT l2_normalize(AVG(embedding))::vector(${dimsRaw}) AS vec
        FROM active_users
      ),
      catalog_vec AS MATERIALIZED (
        SELECT l2_normalize(
          COALESCE(
            (
              SELECT s.catalog_mean::vector(${dimsRaw})
              FROM server_embedding_stats s
              WHERE s.server_id = ${serverId}
                AND s.dimensions = ${dimsRaw}
                AND vector_norm(s.catalog_mean) > 0
              LIMIT 1
            ),
            (
              SELECT AVG(items.embedding)::vector(${dimsRaw})
              FROM items
              WHERE ${baseItemWhere}
            )
          )
        )::vector(${dimsRaw}) AS vec
      )
    `;

    [cravedRows, oversuppliedRows] = await Promise.all([
      db.execute<
        RecommendationCardRawRow & { gap_score: number; is_watched: boolean }
      >(sql`
        ${gapDirectionCtes},
        target_dir AS MATERIALIZED (
          SELECT l2_normalize(a.vec - c.vec)::vector(${dimsRaw}) AS vec
          FROM audience_vec a
          CROSS JOIN catalog_vec c
        ),
        ranked AS (
          SELECT
            items.id,
            (1.0::float8 - ((items.embedding::vector(${dimsRaw})) <=> (SELECT vec FROM target_dir))) AS gap_score,
            (items.id = ANY (SELECT id FROM watched_ids)) AS is_watched
          FROM items
          WHERE ${baseItemWhere}
          ORDER BY (items.embedding::vector(${dimsRaw})) <=> (SELECT vec FROM target_dir) ASC
          LIMIT ${gapSampleSize}
        )
        SELECT
          ${recommendationCardSqlColumns("i")},
          r.gap_score,
          r.is_watched
        FROM ranked r
        JOIN items i
          ON i.server_id = ${serverId}
          AND i.id = r.id
        ORDER BY r.gap_score DESC, i.id ASC
      `),
      db.execute<
        RecommendationCardRawRow & { gap_score: number; is_watched: boolean }
      >(sql`
        ${gapDirectionCtes},
        target_dir AS MATERIALIZED (
          SELECT l2_normalize(c.vec - a.vec)::vector(${dimsRaw}) AS vec
          FROM audience_vec a
          CROSS JOIN catalog_vec c
        ),
        ranked AS (
          SELECT
            items.id,
            (1.0::float8 - ((items.embedding::vector(${dimsRaw})) <=> (SELECT vec FROM target_dir))) AS gap_score,
            (items.id = ANY (SELECT id FROM watched_ids)) AS is_watched
          FROM items
          WHERE ${baseItemWhere}
          ORDER BY (items.embedding::vector(${dimsRaw})) <=> (SELECT vec FROM target_dir) ASC
          LIMIT ${gapSampleSize}
        )
        SELECT
          ${recommendationCardSqlColumns("i")},
          r.gap_score,
          r.is_watched
        FROM ranked r
        JOIN items i
          ON i.server_id = ${serverId}
          AND i.id = r.id
        ORDER BY r.gap_score DESC, i.id ASC
      `),
    ]);
  }

  const catalogGenreCounts = new Map<string, number>();
  for (const row of catalogGenreRows) {
    catalogGenreCounts.set(row.genre, Number(row.cnt));
  }

  const { cravedGenres, oversuppliedGenres } = buildGenreGapSummary({
    craveItemGenres: cravedRows.map((row) => row.card_genres),
    oversupplyItemGenres: oversuppliedRows.map((row) => row.card_genres),
    catalogGenreCounts,
    totalCatalogItems: embeddedCatalogCount,
  });

  const hiddenGems: HiddenGemItem[] = gemRows.map((row) => ({
    item: mapRecommendationCardRow(row),
    avgSimilarity: Number(row.avg_similarity),
    bestSimilarity: Number(row.best_similarity),
    interestedUserCount: Number(row.interested_user_count),
    accessibleUserCount: Number(row.accessible_user_count),
    topUserId: row.top_user_id,
    topUserName: row.top_user_name,
  }));

  const deadWeight: DeadWeightItem[] = deadWeightRows.map((row) => ({
    item: mapRecommendationCardRow(row),
    maxSimilarity: Number(row.max_similarity),
    avgSimilarity: Number(row.avg_similarity),
    bestUserName: row.best_user_name,
    dateCreated: row.date_created
      ? row.date_created instanceof Date
        ? row.date_created.toISOString()
        : String(row.date_created)
      : null,
    sizeBytes: row.size_bytes !== null ? Number(row.size_bytes) : null,
  }));

  const totalDeadWeightBytes = deadWeight.reduce(
    (sum, entry) => sum + (entry.sizeBytes ?? 0),
    0,
  );

  return {
    status: "ready",
    activeUserCount,
    embeddedCatalogCount,
    unwatchedEmbeddedCount,
    hiddenGems,
    deadWeight,
    totalDeadWeightBytes,
    audienceGap: {
      alignment,
      cravedGenres,
      oversuppliedGenres,
      cravedItems: cravedRows.slice(0, gapDisplayLimit).map((row) => ({
        item: mapRecommendationCardRow(row),
        gapScore: Number(row.gap_score),
        isWatched: Boolean(row.is_watched),
      })),
      oversuppliedItems: oversuppliedRows
        .slice(0, gapDisplayLimit)
        .map((row) => ({
          item: mapRecommendationCardRow(row),
          gapScore: Number(row.gap_score),
          isWatched: Boolean(row.is_watched),
        })),
    },
  };
}
