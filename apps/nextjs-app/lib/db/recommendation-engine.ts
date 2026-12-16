"use server";

import {
  computeTasteProfile,
  db,
  type TasteProfileWindow,
} from "@streamystats/database";
import { toPgVectorLiteral } from "@streamystats/database/vector";
import { type SQL, sql } from "drizzle-orm";
import { getBecauseYouWatched } from "./because-you-watched";
import { getStatisticsExclusions } from "./exclusions";
import {
  mapRecommendationCardRow,
  type RecommendationCardItem,
  type RecommendationCardRawRow,
  recommendationCardSqlColumns,
} from "./recommendation-card";

export interface RecommendationResult {
  item: RecommendationCardItem;
  similarity: number;
  /** Watched titles closest to the item: the "because you watched" explanation. */
  basedOn: RecommendationCardItem[];
}

/** Boost factor for items added in the last 14 days */
const FRESHNESS_BOOST = 1.1;
const FRESHNESS_WINDOW_DAYS = 14;

/**
 * Minimum similarity score to include in results.
 * Filters out noise from items with near-zero or negative cosine similarity.
 */
const MIN_SIMILARITY = 0.05;

/**
 * Look up the stored profile's dimension without transferring the full vector
 * across the wire; PostgreSQL reads the vector directly via an InitPlan.
 */
async function getStoredProfileDimensions({
  serverId,
  userId,
}: {
  serverId: number;
  userId: string;
}): Promise<number | null> {
  const rows = await db.execute<{ dims: number }>(sql`
    SELECT vector_dims(embedding)::int AS dims
    FROM user_embeddings
    WHERE user_id = ${userId}
      AND server_id = ${serverId}
      AND vector_norm(embedding) > 0
    LIMIT 1
  `);
  const dims = rows[0]?.dims;
  return typeof dims === "number" && dims > 0 ? dims : null;
}

/**
 * Rank movie and series candidates against the user's taste profile.
 *
 * Without a time window this uses the pre-computed profile directly inside
 * PostgreSQL via the partial HNSW index (`items_embedding_idx`). With one,
 * the profile is computed in-DB from sessions inside the window.
 *
 * @param targetType - "Movie" or "Series" — filters which items to recommend
 * @param includeBasedOn - fill `basedOn` with the watched titles behind each item
 */
export async function getProfileRecommendations({
  serverId,
  userId,
  targetType,
  limit,
  offset = 0,
  viewerUserId,
  timeWindow,
  includeBasedOn = true,
}: {
  serverId: number;
  userId: string;
  targetType: "Movie" | "Series" | "all";
  limit: number;
  offset?: number;
  viewerUserId?: string | null;
  timeWindow?: TasteProfileWindow;
  includeBasedOn?: boolean;
}): Promise<RecommendationResult[]> {
  const hasTimeWindow = Boolean(timeWindow?.start || timeWindow?.end);
  const effectiveViewerUserId =
    viewerUserId === undefined ? userId : (viewerUserId ?? undefined);

  const [profileInfo, { itemLibraryExclusion }] = await Promise.all([
    hasTimeWindow
      ? computeTasteProfile({
          database: db,
          serverId,
          userId,
          now: Date.now(),
          window: timeWindow,
          minItems: 1,
        }).then((profile) =>
          profile?.embedding.some((v) => v !== 0)
            ? { dims: profile.embedding.length, vector: profile.embedding }
            : null,
        )
      : getStoredProfileDimensions({ serverId, userId }).then((dims) =>
          dims ? { dims, vector: null } : null,
        ),
    getStatisticsExclusions(serverId, effectiveViewerUserId),
  ]);

  // No profile yet: the user-embeddings job has not run or there is no history.
  if (!profileInfo) {
    return [];
  }

  const dimsRaw = sql.raw(String(profileInfo.dims));
  const queryVectorSql = profileInfo.vector
    ? sql`(${toPgVectorLiteral(profileInfo.vector)}::vector(${dimsRaw}))`
    : sql`(SELECT embedding::vector(${dimsRaw}) FROM user_embeddings WHERE user_id = ${userId} AND server_id = ${serverId} LIMIT 1)`;

  const freshnessThresholdIso = new Date(
    Date.now() - FRESHNESS_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  // Keep exclusions in PostgreSQL so long histories never lose watched or
  // hidden titles. Split item_id and series_id checks so each uses its own
  // composite partial index on sessions.
  const typeFilter =
    targetType === "all"
      ? sql`items.type IN ('Movie', 'Series')`
      : sql`items.type = ${targetType}`;

  const sharedExclusions: SQL[] = [
    sql`items.server_id = ${serverId}`,
    typeFilter,
    sql`items.deleted_at IS NULL`,
    sql`items.embedding IS NOT NULL`,
    // Inline generated column skips zero vectors without TOAST detoasting.
    sql`items.embedding_bits IS NOT NULL`,
    // Hashed SubPlan against a materialized CTE keeps exclusions as a filter on
    // the HNSW Index Scan so PostgreSQL never inserts a Merge Anti Join + Sort
    // that would drain the full graph under hnsw.iterative_scan = strict_order.
    sql`NOT (items.id = ANY (SELECT id FROM excluded_ids))`,
  ];

  if (itemLibraryExclusion) {
    sharedExclusions.push(itemLibraryExclusion);
  }

  const sharedWhere = sql.join(sharedExclusions, sql` AND `);

  const excludedSources: SQL[] = [
    sql`SELECT item_id AS id FROM hidden_recommendations WHERE server_id = ${serverId} AND user_id = ${userId}`,
    sql`SELECT item_id AS id FROM sessions WHERE server_id = ${serverId} AND user_id = ${userId} AND item_id IS NOT NULL`,
  ];
  if (targetType !== "Movie") {
    excludedSources.push(
      sql`SELECT series_id AS id FROM sessions WHERE server_id = ${serverId} AND user_id = ${userId} AND series_id IS NOT NULL`,
    );
  }
  const excludedUnionSql = sql.join(excludedSources, sql` UNION `);

  // Any title in the exact top (offset + limit) after applying the 1.1x
  // freshness boost must be either in the top (offset + limit) by raw vector
  // distance (retrieved via HNSW) or added within the freshness window
  // (retrieved via items_active_embedded_created_idx).
  const candidatePoolLimit = Math.max(offset + limit, 1);
  const maxDistance = 1 - MIN_SIMILARITY;

  const candidates = await db.execute<
    RecommendationCardRawRow & { similarity: number }
  >(sql`
    WITH excluded_ids AS MATERIALIZED (
      ${excludedUnionSql}
    ),
    hnsw_top AS (
      SELECT
        items.id,
        items.created_at,
        (items.embedding::vector(${dimsRaw})) <=> (${queryVectorSql}) AS distance
      FROM items
      WHERE ${sharedWhere}
        AND vector_dims(items.embedding) = ${dimsRaw}
      ORDER BY (items.embedding::vector(${dimsRaw})) <=> (${queryVectorSql}) ASC
      LIMIT ${candidatePoolLimit}
    ),
    fresh_extra AS (
      SELECT
        items.id,
        items.created_at,
        CASE
          WHEN bit_length(items.embedding_bits) = ${dimsRaw}
            THEN (items.embedding::vector(${dimsRaw})) <=> (${queryVectorSql})
        END AS distance
      FROM items
      WHERE ${sharedWhere}
        AND items.created_at > ${freshnessThresholdIso}::timestamptz
        AND bit_length(items.embedding_bits) = ${dimsRaw}
    ),
    combined AS (
      SELECT id, created_at, distance FROM hnsw_top
      UNION
      SELECT id, created_at, distance FROM fresh_extra
    ),
    ranked AS (
      SELECT
        id,
        (1.0::float8 - distance) * CASE
          WHEN created_at > ${freshnessThresholdIso}::timestamptz
            THEN ${FRESHNESS_BOOST}::float8
          ELSE 1.0::float8
        END AS similarity
      FROM combined
      WHERE distance IS NOT NULL
        AND distance <> 'NaN'::float8
        AND distance < ${maxDistance}::float8
      ORDER BY similarity DESC, id ASC
      LIMIT ${limit}
      OFFSET ${offset}
    )
    SELECT
      ${recommendationCardSqlColumns("i")},
      r.similarity
    FROM ranked r
    JOIN items i ON i.server_id = ${serverId} AND i.id = r.id
    ORDER BY r.similarity DESC, i.id ASC
  `);

  const mappedCandidates = candidates.map((row) => ({
    item: mapRecommendationCardRow(row),
    similarity: Number(row.similarity),
  }));

  const basedOnByItem =
    includeBasedOn && mappedCandidates.length > 0
      ? await getBecauseYouWatched({
          serverId,
          userId,
          itemIds: mappedCandidates.map((row) => row.item.id),
          timeWindow,
          libraryExclusion: itemLibraryExclusion,
        }).catch((error: unknown) => {
          // The explanation is extra; the recommendations are still worth returning without it.
          console.error(
            `[recommendations] userId=${userId} action=basedOnFailed`,
            error,
          );
          return new Map<string, RecommendationCardItem[]>();
        })
      : new Map<string, RecommendationCardItem[]>();

  return mappedCandidates.map((row) => ({
    item: row.item,
    similarity: row.similarity,
    basedOn: basedOnByItem.get(row.item.id) ?? [],
  }));
}
