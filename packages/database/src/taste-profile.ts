import { sql } from "drizzle-orm";
import type { db } from "./connection";
import { normalizeVector } from "./vector";

/** Users with fewer than this many watched items with embeddings get no profile. */
export const MIN_ITEMS_FOR_TASTE_PROFILE = 3;

/** Half-life for recency decay ≈ 200 days. */
const RECENCY_LAMBDA = 0.0035;

/** Base weight applied to items the user "bounced" from (decayed by recency). */
const BOUNCE_WEIGHT = -0.2;

/** Number of episodes to consider a series "fully engaged" for profile weighting. */
const SERIES_FULL_ENGAGEMENT_EPISODES = 5;

/** Minimum average completion per episode to avoid bounce penalty for series. */
const SERIES_BOUNCE_THRESHOLD = 0.15;

/** Minimum average completion to avoid bounce penalty for movies. */
const MOVIES_BOUNCE_THRESHOLD = 0.1;

/** Logarithmic scaling factor for rewatches beyond 100% completion. */
const REWATCH_LOG_SCALE = 0.5;

/**
 * Soft catalog-mean subtraction factor (James-Stein style centering).
 * Removes ~80% of the shared anisotropic mean direction present in text
 * embeddings so profiles reflect distinctive user taste instead of hubs,
 * while remaining compatible with HNSW cosine indexes on raw item vectors.
 */
export const CATALOG_CENTERING_ALPHA = 0.8;

/** Minimum embedded catalog items required before applying catalog centering. */
export const MIN_CATALOG_ITEMS_FOR_CENTERING = 10;

/**
 * Base Rocchio strength for explicit hidden-recommendation negative feedback.
 * Applied in unit-vector space (`v_watched - gamma * v_hidden`) so hiding a
 * title moves both large and small profiles consistently without ever
 * inverting the user's positive watch signal.
 */
export const HIDDEN_FEEDBACK_BASE_STRENGTH = 0.2;

/** Maximum Rocchio pull from hidden recommendations (strictly < 1). */
export const HIDDEN_FEEDBACK_MAX_STRENGTH = 0.5;

const TICKS_PER_SECOND = 10_000_000;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

export interface TasteProfileWatchedItem {
  itemId: string;
  embedding: number[];
  type: "Movie" | "Series";
  /** Seconds played across every session of the movie or the series' episodes. */
  totalPlayDuration: number;
  /** Expected runtime in ticks; for a series, the average episode runtime times the episodes watched. */
  expectedRuntime: number;
  lastWatchedMs: number;
  /** 1 for movies, distinct episodes watched for series. */
  episodeCount: number;
}

export interface TasteProfile {
  embedding: number[];
  itemCount: number;
}

export interface TasteProfileWindow {
  start?: Date;
  end?: Date;
}

export interface BatchTasteProfileResult {
  activeUsers: number;
  usersProcessed: number;
  usersSkipped: number;
  dimensions: number | null;
}

function itemWeight({
  item,
  now,
}: {
  item: TasteProfileWatchedItem;
  now: number;
}): number {
  const daysSinceWatched = Math.max(0, (now - item.lastWatchedMs) / MS_PER_DAY);
  const recencyDecay = Math.exp(-RECENCY_LAMBDA * daysSinceWatched);
  const expectedRuntimeSeconds = item.expectedRuntime / TICKS_PER_SECOND;
  const completion =
    expectedRuntimeSeconds > 0 && item.episodeCount > 0
      ? item.totalPlayDuration / expectedRuntimeSeconds
      : 0;

  if (item.type === "Movie") {
    if (completion < MOVIES_BOUNCE_THRESHOLD) {
      return BOUNCE_WEIGHT * recencyDecay;
    }
    const effectiveCompletion =
      Math.min(completion, 1.0) +
      REWATCH_LOG_SCALE * Math.log1p(Math.max(0, completion - 1.0));
    return effectiveCompletion * recencyDecay;
  }

  if (completion < SERIES_BOUNCE_THRESHOLD) {
    return BOUNCE_WEIGHT * recencyDecay;
  }
  const engagement = Math.min(
    item.episodeCount / SERIES_FULL_ENGAGEMENT_EPISODES,
    1.0,
  );
  const rewatchBoost =
    1.0 + REWATCH_LOG_SCALE * Math.log1p(Math.max(0, completion - 1.0));
  return engagement * rewatchBoost * recencyDecay;
}

/**
 * Weighted, unit-length average of the watched items' embeddings. Items whose
 * embedding dimension differs from the first one are ignored.
 *
 * When `catalogMean` is supplied (from a server catalog of sufficient size),
 * subtracts `CATALOG_CENTERING_ALPHA * catalogMean` from each item vector to
 * cancel embedding anisotropy and catalog hub bias.
 */
export function buildTasteProfile({
  watched,
  now,
  minItems = MIN_ITEMS_FOR_TASTE_PROFILE,
  catalogMean,
  hidden,
}: {
  watched: TasteProfileWatchedItem[];
  now: number;
  minItems?: number;
  catalogMean?: number[] | null;
  /** Embeddings of explicitly hidden recommendations (excluding watched titles). */
  hidden?: number[][];
}): TasteProfile | null {
  if (watched.length === 0 || watched.length < minItems) return null;

  const dims = watched[0].embedding.length;
  if (dims === 0) return null;

  const useCentering = Boolean(catalogMean && catalogMean.length === dims);
  const profile = new Array<number>(dims).fill(0);
  let totalWeight = 0;
  let positiveWeight = 0;
  let counted = 0;

  for (const item of watched) {
    if (item.embedding.length !== dims) continue;
    const weight = itemWeight({ item, now });
    for (let d = 0; d < dims; d++) {
      profile[d] += weight * item.embedding[d];
    }
    totalWeight += weight;
    if (weight > 0) positiveWeight += weight;
    counted++;
  }

  // Require positive watch evidence so users who only bounced do not get an
  // inverted vector pointing opposite to the catalog.
  if (counted < minItems || positiveWeight <= 0) return null;

  if (useCentering && catalogMean) {
    const shift = CATALOG_CENTERING_ALPHA * totalWeight;
    for (let d = 0; d < dims; d++) {
      profile[d] -= shift * catalogMean[d];
    }
  }

  const watchedUnit = normalizeVector(profile);
  if (!watchedUnit.some((v) => v !== 0)) return null;

  if (!hidden || hidden.length === 0) {
    return { embedding: watchedUnit, itemCount: counted };
  }

  const hiddenSum = new Array<number>(dims).fill(0);
  let hiddenCount = 0;
  for (const emb of hidden) {
    if (emb.length !== dims || !emb.some((v) => v !== 0)) continue;
    for (let d = 0; d < dims; d++) {
      hiddenSum[d] += emb[d];
    }
    hiddenCount++;
  }

  if (hiddenCount === 0) {
    return { embedding: watchedUnit, itemCount: counted };
  }

  if (useCentering && catalogMean) {
    const shift = CATALOG_CENTERING_ALPHA * hiddenCount;
    for (let d = 0; d < dims; d++) {
      hiddenSum[d] -= shift * catalogMean[d];
    }
  }

  const hiddenUnit = normalizeVector(hiddenSum);
  if (!hiddenUnit.some((v) => v !== 0)) {
    return { embedding: watchedUnit, itemCount: counted };
  }

  const gamma = Math.min(
    HIDDEN_FEEDBACK_MAX_STRENGTH,
    HIDDEN_FEEDBACK_BASE_STRENGTH * Math.sqrt(hiddenCount),
  );
  const adjusted = new Array<number>(dims);
  for (let d = 0; d < dims; d++) {
    adjusted[d] = watchedUnit[d] - gamma * hiddenUnit[d];
  }
  const normalized = normalizeVector(adjusted);
  if (!normalized.some((v) => v !== 0)) {
    return { embedding: watchedUnit, itemCount: counted };
  }

  return { embedding: normalized, itemCount: counted };
}

function parseVectorText(raw: string): number[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error("Expected pgvector text to parse as an array");
  }
  return parsed;
}

/**
 * Build the SQL expression for a watched item's profile weight.
 * Mirrors `itemWeight` so in-DB aggregation and pure JS stay identical.
 */
function buildSqlItemWeight({
  nowIso,
  typeCol,
  runtimeTicksCol,
  totalPlayCol,
  avgRuntimeTicksCol,
  episodeCountCol,
  lastWatchedCol,
}: {
  nowIso: string;
  typeCol: ReturnType<typeof sql.raw>;
  runtimeTicksCol: ReturnType<typeof sql.raw>;
  totalPlayCol: ReturnType<typeof sql.raw>;
  avgRuntimeTicksCol: ReturnType<typeof sql.raw>;
  episodeCountCol: ReturnType<typeof sql.raw>;
  lastWatchedCol: ReturnType<typeof sql.raw>;
}) {
  const decay = sql`EXP(-${RECENCY_LAMBDA}::float8 * GREATEST(0.0::float8, EXTRACT(EPOCH FROM (${nowIso}::timestamptz - COALESCE(${lastWatchedCol}, ${nowIso}::timestamptz))) / 86400.0::float8))`;
  const movieComp = sql`CASE WHEN COALESCE(${runtimeTicksCol}, 0) > 0 THEN ${totalPlayCol} / (${runtimeTicksCol}::float8 / ${TICKS_PER_SECOND}::float8) ELSE 0.0::float8 END`;
  const seriesComp = sql`CASE WHEN COALESCE(${avgRuntimeTicksCol}, 0) > 0 AND ${episodeCountCol} > 0 THEN ${totalPlayCol} / ((${avgRuntimeTicksCol}::float8 / ${TICKS_PER_SECOND}::float8) * ${episodeCountCol}::float8) ELSE 0.0::float8 END`;

  return sql`CASE
    WHEN ${typeCol} = 'Movie' THEN
      CASE
        WHEN (${movieComp}) < ${MOVIES_BOUNCE_THRESHOLD}::float8
          THEN ${BOUNCE_WEIGHT}::float8 * (${decay})
        ELSE (
          LEAST((${movieComp}), 1.0::float8)
          + ${REWATCH_LOG_SCALE}::float8 * LN(1.0::float8 + GREATEST(0.0::float8, (${movieComp}) - 1.0::float8))
        ) * (${decay})
      END
    ELSE
      CASE
        WHEN (${seriesComp}) < ${SERIES_BOUNCE_THRESHOLD}::float8
          THEN ${BOUNCE_WEIGHT}::float8 * (${decay})
        ELSE LEAST(${episodeCountCol}::float8 / ${SERIES_FULL_ENGAGEMENT_EPISODES}::float8, 1.0::float8)
          * (1.0::float8 + ${REWATCH_LOG_SCALE}::float8 * LN(1.0::float8 + GREATEST(0.0::float8, (${seriesComp}) - 1.0::float8)))
          * (${decay})
      END
  END`;
}

/**
 * Recompute and persist the server's catalog embedding mean and all active
 * users' taste profiles inside PostgreSQL in a single pass.
 *
 * Keeping weighted vector summation inside pgvector avoids serializing and
 * transferring hundreds of 1536-float item embeddings per user over the wire.
 */
export async function computeAndUpsertServerTasteProfiles({
  database,
  serverId,
  activeSince,
  now,
  minItems = MIN_ITEMS_FOR_TASTE_PROFILE,
}: {
  database: Pick<typeof db, "execute">;
  serverId: number;
  activeSince: Date;
  now: number;
  minItems?: number;
}): Promise<BatchTasteProfileResult> {
  const nowIso = new Date(now).toISOString();
  const activeSinceIso = activeSince.toISOString();

  // Keep multi-user session hash aggregation in memory for this transaction
  // instead of spilling batches to disk under PostgreSQL's default 4MB work_mem.
  await database.execute(sql`SET LOCAL work_mem = '32MB'`);

  // Check whether the cached catalog centroid already reflects the current
  // active embedded catalog (matching dominant dimension, count, and latest
  // item update) before rescanning all full vectors for AVG(embedding).
  const freshnessRows = await database.execute<{
    dimensions: number;
    item_count: number;
    is_fresh: boolean;
  }>(sql`
    WITH catalog_summary AS (
      SELECT
        bit_length(embedding_bits)::int AS dimensions,
        COUNT(*)::int AS item_count,
        MAX(updated_at) AS latest_updated_at
      FROM items
      WHERE server_id = ${serverId}
        AND deleted_at IS NULL
        AND type IN ('Movie', 'Series')
        AND embedding_bits IS NOT NULL
      GROUP BY bit_length(embedding_bits)
      ORDER BY COUNT(*) DESC
      LIMIT 1
    )
    SELECT
      c.dimensions,
      c.item_count,
      (
        s.server_id IS NOT NULL
        AND s.dimensions = c.dimensions
        AND s.item_count = c.item_count
        AND s.updated_at >= c.latest_updated_at
      ) AS is_fresh
    FROM catalog_summary c
    LEFT JOIN server_embedding_stats s ON s.server_id = ${serverId}
  `);

  const catalogMeta = freshnessRows[0];
  if (!catalogMeta) {
    const activeCountRows = await database.execute<{ cnt: number }>(sql`
      SELECT COUNT(*)::int AS cnt
      FROM users
      WHERE server_id = ${serverId}
        AND last_activity_date >= ${activeSinceIso}::timestamptz
    `);
    const activeUsers = Number(activeCountRows[0]?.cnt ?? 0);
    return {
      activeUsers,
      usersProcessed: 0,
      usersSkipped: activeUsers,
      dimensions: null,
    };
  }

  const targetDims = Number(catalogMeta.dimensions);
  if (!catalogMeta.is_fresh) {
    await database.execute(sql`
      WITH stats AS (
        SELECT
          bit_length(embedding_bits)::int AS dimensions,
          COUNT(*)::int AS item_count,
          AVG(embedding) AS catalog_mean
        FROM items
        WHERE server_id = ${serverId}
          AND deleted_at IS NULL
          AND type IN ('Movie', 'Series')
          AND embedding_bits IS NOT NULL
        GROUP BY bit_length(embedding_bits)
        ORDER BY COUNT(*) DESC
        LIMIT 1
      )
      INSERT INTO server_embedding_stats (server_id, catalog_mean, item_count, dimensions, updated_at)
      SELECT ${serverId}, catalog_mean, item_count, dimensions, ${nowIso}::timestamptz
      FROM stats
      ON CONFLICT (server_id) DO UPDATE SET
        catalog_mean = EXCLUDED.catalog_mean,
        item_count = EXCLUDED.item_count,
        dimensions = EXCLUDED.dimensions,
        updated_at = EXCLUDED.updated_at
    `);
  }
  const weightExpr = buildSqlItemWeight({
    nowIso,
    typeCol: sql.raw("j.type"),
    runtimeTicksCol: sql.raw("j.runtime_ticks"),
    totalPlayCol: sql.raw("j.total_play"),
    avgRuntimeTicksCol: sql.raw("j.avg_rt"),
    episodeCountCol: sql.raw("j.ep_count"),
    lastWatchedCol: sql.raw("j.last_watched"),
  });

  // Two-stage HashAggregate avoids PostgreSQL's sort-based COUNT(DISTINCT)
  // and scans sessions via the covering sessions_taste_profile_idx index.
  const resultRows = await database.execute<{
    active_users: number;
    upserted_users: number;
  }>(sql`
    WITH active_users AS MATERIALIZED (
      SELECT id
      FROM users
      WHERE server_id = ${serverId}
        AND last_activity_date >= ${activeSinceIso}::timestamptz
    ),
    per_item AS (
      SELECT
        s.user_id,
        COALESCE(s.series_id, s.item_id) AS title_id,
        (s.series_id IS NOT NULL) AS is_series,
        s.item_id,
        SUM(s.play_duration)::float8 AS play_dur,
        SUM(s.runtime_ticks)::float8 AS sum_rt,
        COUNT(s.runtime_ticks)::int AS cnt_rt,
        MAX(s.end_time) AS last_watched
      FROM sessions s
      JOIN active_users au ON au.id = s.user_id
      WHERE s.server_id = ${serverId}
        AND s.play_duration IS NOT NULL
        AND COALESCE(s.series_id, s.item_id) IS NOT NULL
      GROUP BY s.user_id, COALESCE(s.series_id, s.item_id), (s.series_id IS NOT NULL), s.item_id
    ),
    agg_sessions AS MATERIALIZED (
      SELECT
        user_id,
        title_id,
        is_series,
        COUNT(*)::int AS ep_count,
        SUM(play_dur)::float8 AS total_play,
        CASE WHEN SUM(cnt_rt) > 0 THEN SUM(sum_rt) / SUM(cnt_rt) ELSE 0.0::float8 END AS avg_rt,
        MAX(last_watched) AS last_watched
      FROM per_item
      GROUP BY user_id, title_id, is_series
    ),
    joined AS MATERIALIZED (
      SELECT
        a.user_id,
        i.type,
        i.runtime_ticks,
        i.embedding,
        bit_length(i.embedding_bits)::int AS dims,
        a.ep_count,
        a.total_play,
        a.avg_rt,
        a.last_watched
      FROM agg_sessions a
      JOIN items i
        ON i.server_id = ${serverId}
        AND i.id = a.title_id
        AND ((a.is_series AND i.type = 'Series') OR (NOT a.is_series AND i.type = 'Movie'))
        AND i.embedding_bits IS NOT NULL
    ),
    weighted AS (
      SELECT
        j.user_id,
        j.embedding,
        (${weightExpr})::float8 AS weight
      FROM joined j
      WHERE j.dims = ${targetDims}::int
    ),
    user_sums AS (
      SELECT
        w.user_id,
        COUNT(*)::int AS item_count,
        SUM(w.weight)::float8 AS sum_weight,
        SUM(w.embedding * array_fill(w.weight::real, ARRAY[${targetDims}::int])::vector) AS raw_sum
      FROM weighted w
      GROUP BY w.user_id
      HAVING COUNT(*) >= ${minItems}::int
        AND SUM(CASE WHEN w.weight > 0 THEN w.weight ELSE 0.0::float8 END) > 0
    ),
    hidden_raw AS (
      SELECT DISTINCT
        hr.user_id,
        hr.item_id
      FROM hidden_recommendations hr
      JOIN active_users au ON au.id = hr.user_id
      WHERE hr.server_id = ${serverId}
        AND NOT EXISTS (
          SELECT 1
          FROM agg_sessions a
          WHERE a.user_id = hr.user_id
            AND a.title_id = hr.item_id
        )
    ),
    hidden_joined AS MATERIALIZED (
      SELECT
        hr.user_id,
        i.embedding,
        bit_length(i.embedding_bits)::int AS dims
      FROM hidden_raw hr
      JOIN items i
        ON i.server_id = ${serverId}
        AND i.id = hr.item_id
        AND i.deleted_at IS NULL
        AND i.type IN ('Movie', 'Series')
        AND i.embedding_bits IS NOT NULL
    ),
    hidden_sums AS (
      SELECT
        hj.user_id,
        COUNT(*)::int AS hidden_count,
        SUM(hj.embedding) AS raw_hidden_sum
      FROM hidden_joined hj
      WHERE hj.dims = ${targetDims}::int
      GROUP BY hj.user_id
    ),
    centered AS (
      SELECT
        us.user_id,
        us.item_count,
        CASE
          WHEN s.item_count >= ${MIN_CATALOG_ITEMS_FOR_CENTERING}::int
            THEN us.raw_sum - (s.catalog_mean * array_fill((${CATALOG_CENTERING_ALPHA}::float8 * us.sum_weight)::real, ARRAY[${targetDims}::int])::vector)
          ELSE us.raw_sum
        END AS watched_vec,
        hs.hidden_count,
        CASE
          WHEN hs.hidden_count IS NULL THEN NULL
          WHEN s.item_count >= ${MIN_CATALOG_ITEMS_FOR_CENTERING}::int
            THEN hs.raw_hidden_sum - (s.catalog_mean * array_fill((${CATALOG_CENTERING_ALPHA}::float8 * hs.hidden_count::float8)::real, ARRAY[${targetDims}::int])::vector)
          ELSE hs.raw_hidden_sum
        END AS hidden_vec
      FROM user_sums us
      JOIN server_embedding_stats s ON s.server_id = ${serverId}
      LEFT JOIN hidden_sums hs ON hs.user_id = us.user_id
    ),
    adjusted AS (
      SELECT
        c.user_id,
        c.item_count,
        CASE
          WHEN c.hidden_vec IS NOT NULL AND vector_norm(c.hidden_vec) > 1e-10
            THEN l2_normalize(c.watched_vec) - (
              l2_normalize(c.hidden_vec) * array_fill(
                LEAST(
                  ${HIDDEN_FEEDBACK_MAX_STRENGTH}::float8,
                  ${HIDDEN_FEEDBACK_BASE_STRENGTH}::float8 * SQRT(c.hidden_count::float8)
                )::real,
                ARRAY[${targetDims}::int]
              )::vector
            )
          ELSE c.watched_vec
        END AS final_vec
      FROM centered c
      WHERE vector_norm(c.watched_vec) > 1e-10
    ),
    normalized AS (
      SELECT
        user_id,
        item_count,
        l2_normalize(final_vec) AS embedding
      FROM adjusted
      WHERE vector_norm(final_vec) > 1e-10
    ),
    upserted AS (
      INSERT INTO user_embeddings (user_id, server_id, embedding, item_count, last_calculated_at, updated_at)
      SELECT
        n.user_id,
        ${serverId},
        n.embedding,
        n.item_count,
        ${nowIso}::timestamptz,
        ${nowIso}::timestamptz
      FROM normalized n
      ON CONFLICT (user_id, server_id) DO UPDATE SET
        embedding = EXCLUDED.embedding,
        item_count = EXCLUDED.item_count,
        last_calculated_at = EXCLUDED.last_calculated_at,
        updated_at = EXCLUDED.updated_at
      RETURNING user_id
    )
    SELECT
      (SELECT COUNT(*)::int FROM active_users) AS active_users,
      (SELECT COUNT(*)::int FROM upserted) AS upserted_users
  `);

  const activeUsers = Number(resultRows[0]?.active_users ?? 0);
  const usersProcessed = Number(resultRows[0]?.upserted_users ?? 0);

  return {
    activeUsers,
    usersProcessed,
    usersSkipped: Math.max(0, activeUsers - usersProcessed),
    dimensions: targetDims,
  };
}

/**
 * Build a user's taste profile from their watch history on one server directly
 * inside PostgreSQL. With a window, only sessions that started inside it count.
 */
export async function computeTasteProfile({
  database,
  serverId,
  userId,
  now,
  window,
  minItems = MIN_ITEMS_FOR_TASTE_PROFILE,
}: {
  database: Pick<typeof db, "execute">;
  serverId: number;
  userId: string;
  now: number;
  window?: TasteProfileWindow;
  minItems?: number;
}): Promise<TasteProfile | null> {
  const nowIso = new Date(now).toISOString();
  const windowConditions = [
    sql`s.server_id = ${serverId}`,
    sql`s.user_id = ${userId}`,
    sql`s.play_duration IS NOT NULL`,
    sql`COALESCE(s.series_id, s.item_id) IS NOT NULL`,
  ];
  if (window?.start) {
    windowConditions.push(
      sql`s.start_time >= ${window.start.toISOString()}::timestamptz`,
    );
  }
  if (window?.end) {
    windowConditions.push(
      sql`s.start_time <= ${window.end.toISOString()}::timestamptz`,
    );
  }
  const sessionWhere = sql.join(windowConditions, sql` AND `);

  const weightExpr = buildSqlItemWeight({
    nowIso,
    typeCol: sql.raw("j.type"),
    runtimeTicksCol: sql.raw("j.runtime_ticks"),
    totalPlayCol: sql.raw("j.total_play"),
    avgRuntimeTicksCol: sql.raw("j.avg_rt"),
    episodeCountCol: sql.raw("j.ep_count"),
    lastWatchedCol: sql.raw("j.last_watched"),
  });

  const rows = await database.execute<{
    embedding: string;
    item_count: number;
  }>(sql`
    WITH per_item AS (
      SELECT
        COALESCE(s.series_id, s.item_id) AS title_id,
        (s.series_id IS NOT NULL) AS is_series,
        s.item_id,
        SUM(s.play_duration)::float8 AS play_dur,
        SUM(s.runtime_ticks)::float8 AS sum_rt,
        COUNT(s.runtime_ticks)::int AS cnt_rt,
        MAX(s.end_time) AS last_watched
      FROM sessions s
      WHERE ${sessionWhere}
      GROUP BY COALESCE(s.series_id, s.item_id), (s.series_id IS NOT NULL), s.item_id
    ),
    agg AS MATERIALIZED (
      SELECT
        title_id,
        is_series,
        COUNT(*)::int AS ep_count,
        SUM(play_dur)::float8 AS total_play,
        CASE WHEN SUM(cnt_rt) > 0 THEN SUM(sum_rt) / SUM(cnt_rt) ELSE 0.0::float8 END AS avg_rt,
        MAX(last_watched) AS last_watched
      FROM per_item
      GROUP BY title_id, is_series
    ),
    joined AS MATERIALIZED (
      SELECT
        i.type,
        i.runtime_ticks,
        i.embedding,
        bit_length(i.embedding_bits)::int AS dims,
        a.ep_count,
        a.total_play,
        a.avg_rt,
        a.last_watched
      FROM agg a
      JOIN items i
        ON i.server_id = ${serverId}
        AND i.id = a.title_id
        AND ((a.is_series AND i.type = 'Series') OR (NOT a.is_series AND i.type = 'Movie'))
        AND i.embedding_bits IS NOT NULL
    ),
    target_dims AS MATERIALIZED (
      SELECT dims
      FROM joined
      GROUP BY dims
      ORDER BY COUNT(*) DESC
      LIMIT 1
    ),
    weighted AS (
      SELECT
        j.embedding,
        j.dims,
        (${weightExpr})::float8 AS weight
      FROM joined j
      JOIN target_dims td ON j.dims = td.dims
    ),
    profile_sum AS (
      SELECT
        MAX(w.dims)::int AS dims,
        COUNT(*)::int AS item_count,
        SUM(w.weight)::float8 AS sum_weight,
        SUM(w.embedding * array_fill(w.weight::real, ARRAY[w.dims::int])::vector) AS raw_sum
      FROM weighted w
      HAVING COUNT(*) >= ${minItems}::int
        AND SUM(CASE WHEN w.weight > 0 THEN w.weight ELSE 0.0::float8 END) > 0
    ),
    hidden_raw AS (
      SELECT DISTINCT hr.item_id
      FROM hidden_recommendations hr
      WHERE hr.server_id = ${serverId}
        AND hr.user_id = ${userId}
        AND NOT EXISTS (
          SELECT 1
          FROM agg a
          WHERE a.title_id = hr.item_id
        )
    ),
    hidden_joined AS MATERIALIZED (
      SELECT
        i.embedding,
        bit_length(i.embedding_bits)::int AS dims
      FROM hidden_raw hr
      JOIN items i
        ON i.server_id = ${serverId}
        AND i.id = hr.item_id
        AND i.deleted_at IS NULL
        AND i.type IN ('Movie', 'Series')
        AND i.embedding_bits IS NOT NULL
    ),
    hidden_sum AS (
      SELECT
        COUNT(*)::int AS hidden_count,
        SUM(hj.embedding) AS raw_hidden_sum
      FROM hidden_joined hj
      JOIN target_dims td ON hj.dims = td.dims
      HAVING COUNT(*) > 0
    ),
    centered AS (
      SELECT
        ps.dims,
        ps.item_count,
        CASE
          WHEN st.item_count >= ${MIN_CATALOG_ITEMS_FOR_CENTERING}::int AND st.dimensions = ps.dims
            THEN ps.raw_sum - (st.catalog_mean * array_fill((${CATALOG_CENTERING_ALPHA}::float8 * ps.sum_weight)::real, ARRAY[ps.dims::int])::vector)
          ELSE ps.raw_sum
        END AS watched_vec,
        hs.hidden_count,
        CASE
          WHEN hs.hidden_count IS NULL THEN NULL
          WHEN st.item_count >= ${MIN_CATALOG_ITEMS_FOR_CENTERING}::int AND st.dimensions = ps.dims
            THEN hs.raw_hidden_sum - (st.catalog_mean * array_fill((${CATALOG_CENTERING_ALPHA}::float8 * hs.hidden_count::float8)::real, ARRAY[ps.dims::int])::vector)
          ELSE hs.raw_hidden_sum
        END AS hidden_vec
      FROM profile_sum ps
      LEFT JOIN server_embedding_stats st ON st.server_id = ${serverId}
      LEFT JOIN hidden_sum hs ON TRUE
    ),
    adjusted AS (
      SELECT
        c.item_count,
        CASE
          WHEN c.hidden_vec IS NOT NULL AND vector_norm(c.hidden_vec) > 1e-10
            THEN l2_normalize(c.watched_vec) - (
              l2_normalize(c.hidden_vec) * array_fill(
                LEAST(
                  ${HIDDEN_FEEDBACK_MAX_STRENGTH}::float8,
                  ${HIDDEN_FEEDBACK_BASE_STRENGTH}::float8 * SQRT(c.hidden_count::float8)
                )::real,
                ARRAY[c.dims::int]
              )::vector
            )
          ELSE c.watched_vec
        END AS final_vec
      FROM centered c
      WHERE vector_norm(c.watched_vec) > 1e-10
    )
    SELECT
      l2_normalize(final_vec)::text AS embedding,
      item_count
    FROM adjusted
    WHERE vector_norm(final_vec) > 1e-10
  `);

  const row = rows[0];
  if (!row?.embedding) return null;

  return {
    embedding: parseVectorText(row.embedding),
    itemCount: Number(row.item_count),
  };
}

/**
 * Recompute and upsert a single user's stored taste profile (for example right
 * after hiding a recommendation so their vector adjusts immediately).
 */
export async function refreshUserTasteProfile({
  database,
  serverId,
  userId,
  now,
  minItems = MIN_ITEMS_FOR_TASTE_PROFILE,
}: {
  database: Pick<typeof db, "transaction">;
  serverId: number;
  userId: string;
  now: number;
  minItems?: number;
}): Promise<TasteProfile | null> {
  const nowIso = new Date(now).toISOString();

  return database.transaction(async (tx) => {
    // Coordinate with permanent user merges using the same shared advisory lock
    // key as the batch user-embeddings job.
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock_shared(582, ${serverId})`,
    );

    const profile = await computeTasteProfile({
      database: tx,
      serverId,
      userId,
      now,
      minItems,
    });
    if (!profile) return null;

    const vectorLiteral = `[${profile.embedding.join(",")}]`;
    await tx.execute(sql`
      INSERT INTO user_embeddings (user_id, server_id, embedding, item_count, last_calculated_at, updated_at)
      VALUES (
        ${userId},
        ${serverId},
        ${vectorLiteral}::vector,
        ${profile.itemCount}::int,
        ${nowIso}::timestamptz,
        ${nowIso}::timestamptz
      )
      ON CONFLICT (user_id, server_id) DO UPDATE SET
        embedding = EXCLUDED.embedding,
        item_count = EXCLUDED.item_count,
        last_calculated_at = EXCLUDED.last_calculated_at,
        updated_at = EXCLUDED.updated_at
    `);

    return profile;
  });
}
