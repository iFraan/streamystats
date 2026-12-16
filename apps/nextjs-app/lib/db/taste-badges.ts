"use server";

import "server-only";

import {
  CATALOG_CENTERING_ALPHA,
  computeTasteProfile,
  db,
  MIN_CATALOG_ITEMS_FOR_CENTERING,
  normalizeVector,
  type TasteProfileWindow,
  toPgVectorLiteral,
} from "@streamystats/database";
import { type SQL, sql } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import {
  computePairwiseEclecticism,
  computeTasteDriftScore,
  DRIFT_WINDOW_DAYS,
  MIN_ITEMS_FOR_DRIFT,
  MIN_ITEMS_FOR_ECLECTICISM,
  summarizeTopGenres,
} from "@/lib/taste-badges";
import { getStatisticsExclusions } from "./exclusions";
import {
  mapRecommendationCardRow,
  type RecommendationCardItem,
  type RecommendationCardRawRow,
  recommendationCardSqlColumns,
} from "./recommendation-card";

const TICKS_PER_SECOND = 10_000_000;
const RECENCY_LAMBDA = 0.0035;
const MOVIES_BOUNCE_THRESHOLD = 0.1;
const SERIES_BOUNCE_THRESHOLD = 0.15;
const SERIES_FULL_ENGAGEMENT_EPISODES = 5;
const REWATCH_LOG_SCALE = 0.5;

export interface TasteEclecticismResult {
  score: number;
  itemCount: number;
}

export interface UserTasteDriftResult {
  score: number;
  windowDays: number;
  recentItemCount: number;
  pullingTowardGenres: string[];
  recentDrivers: RecommendationCardItem[];
  pullRecommendations: Array<{
    item: RecommendationCardItem;
    similarity: number;
  }>;
}

export interface UserTasteInsights {
  eclecticism: TasteEclecticismResult | null;
  drift: UserTasteDriftResult | null;
}

export interface WrappedYearShiftResult {
  previousYear: number;
  driftScore: number;
  movedTowardGenres: string[];
  movedAwayGenres: string[];
  movedTowardItems: RecommendationCardItem[];
  movedAwayItems: RecommendationCardItem[];
}

export interface WrappedOutlierWatch {
  item: RecommendationCardItem;
  similarity: number;
  playDurationSeconds: number;
  episodeCount: number;
}

export interface WrappedTasteInsights {
  eclecticism: TasteEclecticismResult | null;
  yearItemCount: number;
  yearOverYearShift: WrappedYearShiftResult | null;
  outlierWatch: WrappedOutlierWatch | null;
}

function dotProduct(left: number[], right: number[]): number {
  let sum = 0;
  for (let i = 0; i < left.length; i++) {
    sum += left[i] * right[i];
  }
  return sum;
}

function subtractAndNormalize(
  left: number[],
  right: number[],
): number[] | null {
  if (left.length === 0 || left.length !== right.length) return null;
  const diff = new Array<number>(left.length);
  let normSq = 0;
  for (let i = 0; i < left.length; i++) {
    const val = left[i] - right[i];
    diff[i] = val;
    normSq += val * val;
  }
  if (normSq <= 1e-12) return null;
  return normalizeVector(diff);
}

/**
 * Compute unbiased weighted pairwise eclecticism (1 - mean pairwise cosine
 * across distinct positively-watched items) in one SQL pass using the
 * covering `sessions_taste_profile_idx` index.
 */
async function computeUserEclecticism({
  serverId,
  userId,
  now,
  window,
  minItems = MIN_ITEMS_FOR_ECLECTICISM,
}: {
  serverId: number;
  userId: string;
  now: number;
  window?: TasteProfileWindow;
  minItems?: number;
}): Promise<TasteEclecticismResult | null> {
  const nowIso = new Date(now).toISOString();
  const conditions: SQL[] = [
    sql`s.server_id = ${serverId}`,
    sql`s.user_id = ${userId}`,
    sql`s.play_duration IS NOT NULL`,
    sql`COALESCE(s.series_id, s.item_id) IS NOT NULL`,
  ];
  if (window?.start) {
    conditions.push(
      sql`s.start_time >= ${window.start.toISOString()}::timestamptz`,
    );
  }
  if (window?.end) {
    conditions.push(
      sql`s.start_time <= ${window.end.toISOString()}::timestamptz`,
    );
  }
  const sessionWhere = sql.join(conditions, sql` AND `);

  const decay = sql`EXP(-${RECENCY_LAMBDA}::float8 * GREATEST(0.0::float8, EXTRACT(EPOCH FROM (${nowIso}::timestamptz - COALESCE(j.last_watched, ${nowIso}::timestamptz))) / 86400.0::float8))`;
  const movieComp = sql`CASE WHEN COALESCE(j.runtime_ticks, 0) > 0 THEN j.total_play / (j.runtime_ticks::float8 / ${TICKS_PER_SECOND}::float8) ELSE 0.0::float8 END`;
  const seriesComp = sql`CASE WHEN COALESCE(j.avg_rt, 0) > 0 AND j.ep_count > 0 THEN j.total_play / ((j.avg_rt::float8 / ${TICKS_PER_SECOND}::float8) * j.ep_count::float8) ELSE 0.0::float8 END`;

  const positiveWeightExpr = sql`CASE
    WHEN j.type = 'Movie' THEN
      CASE
        WHEN (${movieComp}) < ${MOVIES_BOUNCE_THRESHOLD}::float8 THEN 0.0::float8
        ELSE (
          LEAST((${movieComp}), 1.0::float8)
          + ${REWATCH_LOG_SCALE}::float8 * LN(1.0::float8 + GREATEST(0.0::float8, (${movieComp}) - 1.0::float8))
        ) * (${decay})
      END
    ELSE
      CASE
        WHEN (${seriesComp}) < ${SERIES_BOUNCE_THRESHOLD}::float8 THEN 0.0::float8
        ELSE LEAST(j.ep_count::float8 / ${SERIES_FULL_ENGAGEMENT_EPISODES}::float8, 1.0::float8)
          * (1.0::float8 + ${REWATCH_LOG_SCALE}::float8 * LN(1.0::float8 + GREATEST(0.0::float8, (${seriesComp}) - 1.0::float8)))
          * (${decay})
      END
  END`;

  const rows = await db.execute<{
    item_count: number;
    sum_weight: number | null;
    sum_weight_sq: number | null;
    sum_norm_sq: number | null;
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
        (${positiveWeightExpr})::float8 AS weight
      FROM joined j
      JOIN target_dims td ON j.dims = td.dims
    ),
    centered AS (
      SELECT
        w.dims,
        w.weight,
        CASE
          WHEN st.item_count >= ${MIN_CATALOG_ITEMS_FOR_CENTERING}::int
            AND st.dimensions = w.dims
            THEN w.embedding - (st.catalog_mean * array_fill(${CATALOG_CENTERING_ALPHA}::real, ARRAY[w.dims::int])::vector)
          ELSE w.embedding
        END AS vec
      FROM weighted w
      LEFT JOIN server_embedding_stats st ON st.server_id = ${serverId}
      WHERE w.weight > 0
    ),
    normalized AS (
      SELECT
        dims,
        weight,
        l2_normalize(vec) AS unit_vec
      FROM centered
      WHERE vector_norm(vec) > 1e-10
    )
    SELECT
      COUNT(*)::int AS item_count,
      SUM(weight)::float8 AS sum_weight,
      SUM(weight * weight)::float8 AS sum_weight_sq,
      POWER(
        vector_norm(
          SUM(unit_vec * array_fill(weight::real, ARRAY[dims::int])::vector)
        ),
        2
      )::float8 AS sum_norm_sq
    FROM normalized
    HAVING COUNT(*) >= ${minItems}::int
  `);

  const row = rows[0];
  if (
    !row ||
    row.sum_weight === null ||
    row.sum_weight_sq === null ||
    row.sum_norm_sq === null
  ) {
    return null;
  }

  const score = computePairwiseEclecticism({
    sumNormSquared: Number(row.sum_norm_sq),
    sumWeight: Number(row.sum_weight),
    sumWeightSquared: Number(row.sum_weight_sq),
  });
  if (score === null) {
    return null;
  }

  return {
    score,
    itemCount: Number(row.item_count),
  };
}

/**
 * Find titles the user watched inside `window` sitting closest to a unit target
 * direction (e.g., `normalize(v_recent - v_alltime)`).
 */
async function getWatchedTitlesAlongDirection({
  serverId,
  userId,
  window,
  directionVector,
  limit = 3,
}: {
  serverId: number;
  userId: string;
  window: TasteProfileWindow;
  directionVector: number[];
  limit?: number;
}): Promise<RecommendationCardItem[]> {
  if (directionVector.length === 0) return [];
  const dimsRaw = sql.raw(String(directionVector.length));
  const dirLit = toPgVectorLiteral(directionVector);

  const conditions: SQL[] = [
    sql`s.server_id = ${serverId}`,
    sql`s.user_id = ${userId}`,
    sql`s.play_duration IS NOT NULL`,
    sql`COALESCE(s.series_id, s.item_id) IS NOT NULL`,
  ];
  if (window.start) {
    conditions.push(
      sql`s.start_time >= ${window.start.toISOString()}::timestamptz`,
    );
  }
  if (window.end) {
    conditions.push(
      sql`s.start_time <= ${window.end.toISOString()}::timestamptz`,
    );
  }
  const sessionWhere = sql.join(conditions, sql` AND `);

  const rows = await db.execute<RecommendationCardRawRow>(sql`
    WITH watched_titles AS MATERIALIZED (
      SELECT DISTINCT
        COALESCE(s.series_id, s.item_id) AS title_id,
        (s.series_id IS NOT NULL) AS is_series
      FROM sessions s
      WHERE ${sessionWhere}
    )
    SELECT ${recommendationCardSqlColumns("i")}
    FROM watched_titles wt
    JOIN items i
      ON i.server_id = ${serverId}
      AND i.id = wt.title_id
      AND ((wt.is_series AND i.type = 'Series') OR (NOT wt.is_series AND i.type = 'Movie'))
      AND i.deleted_at IS NULL
      AND i.embedding IS NOT NULL
      AND i.embedding_bits IS NOT NULL
      AND bit_length(i.embedding_bits) = ${dimsRaw}
    ORDER BY (i.embedding::vector(${dimsRaw})) <=> (${dirLit}::vector(${dimsRaw})) ASC
    LIMIT ${limit}
  `);

  return rows.map(mapRecommendationCardRow);
}

/**
 * Cached per-user Taste Eclecticism and 60-day Taste Drift insights for
 * `/users/[userId]`. Zero schema migrations required.
 */
export async function getUserTasteInsights({
  serverId,
  userId,
  viewerUserId,
}: {
  serverId: number;
  userId: string;
  viewerUserId?: string;
}): Promise<UserTasteInsights> {
  "use cache";
  cacheTag("user-analytics");
  cacheLife("hours");

  const now = Date.now();
  const recentWindow: TasteProfileWindow = {
    start: new Date(now - DRIFT_WINDOW_DAYS * 24 * 60 * 60 * 1000),
  };

  const [eclecticism, recentProfile, { itemLibraryExclusion }] =
    await Promise.all([
      computeUserEclecticism({ serverId, userId, now }).catch(() => null),
      computeTasteProfile({
        database: db,
        serverId,
        userId,
        now,
        window: recentWindow,
        minItems: MIN_ITEMS_FOR_DRIFT,
      }).catch(() => null),
      getStatisticsExclusions(serverId, viewerUserId),
    ]);

  let drift: UserTasteDriftResult | null = null;

  if (recentProfile?.embedding.some((val) => val !== 0)) {
    const dims = recentProfile.embedding.length;
    const dimsRaw = sql.raw(String(dims));
    const recentLit = toPgVectorLiteral(recentProfile.embedding);

    const driftRows = await db.execute<{
      cosine_similarity: number | null;
      delta_vec: string | null;
    }>(sql`
      SELECT
        (1.0::float8 - ((ue.embedding::vector(${dimsRaw})) <=> (${recentLit}::vector(${dimsRaw}))))::float8 AS cosine_similarity,
        CASE
          WHEN vector_norm((${recentLit}::vector(${dimsRaw})) - (ue.embedding::vector(${dimsRaw}))) > 1e-6
            THEN l2_normalize((${recentLit}::vector(${dimsRaw})) - (ue.embedding::vector(${dimsRaw})))::text
        END AS delta_vec
      FROM user_embeddings ue
      WHERE ue.server_id = ${serverId}
        AND ue.user_id = ${userId}
        AND vector_norm(ue.embedding) > 0
        AND vector_dims(ue.embedding) = ${dimsRaw}
      LIMIT 1
    `);

    const driftRow = driftRows[0];
    const driftScore = computeTasteDriftScore(
      driftRow?.cosine_similarity !== null &&
        driftRow?.cosine_similarity !== undefined
        ? Number(driftRow.cosine_similarity)
        : null,
    );

    if (driftScore !== null) {
      let deltaVector: number[] | null = null;
      if (driftRow?.delta_vec) {
        const parsed: unknown = JSON.parse(driftRow.delta_vec);
        if (Array.isArray(parsed) && parsed.length === dims) {
          deltaVector = parsed.map(Number);
        }
      }

      const [recentDrivers, pullRecommendations] = deltaVector
        ? await Promise.all([
            getWatchedTitlesAlongDirection({
              serverId,
              userId,
              window: recentWindow,
              directionVector: deltaVector,
              limit: 3,
            }).catch(() => []),
            (async () => {
              const deltaLit = toPgVectorLiteral(deltaVector);
              const conditions: SQL[] = [
                sql`items.server_id = ${serverId}`,
                sql`items.type IN ('Movie', 'Series')`,
                sql`items.deleted_at IS NULL`,
                sql`items.embedding IS NOT NULL`,
                sql`items.embedding_bits IS NOT NULL`,
                sql`vector_dims(items.embedding) = ${dimsRaw}`,
                sql`NOT (items.id = ANY (SELECT id FROM excluded_ids))`,
              ];
              if (itemLibraryExclusion) {
                conditions.push(itemLibraryExclusion);
              }
              const whereClause = sql.join(conditions, sql` AND `);

              const recRows = await db.execute<
                RecommendationCardRawRow & { similarity: number }
              >(sql`
                WITH excluded_ids AS MATERIALIZED (
                  SELECT item_id AS id
                  FROM hidden_recommendations
                  WHERE server_id = ${serverId} AND user_id = ${userId}
                  UNION
                  SELECT item_id AS id
                  FROM sessions
                  WHERE server_id = ${serverId} AND user_id = ${userId} AND item_id IS NOT NULL
                  UNION
                  SELECT series_id AS id
                  FROM sessions
                  WHERE server_id = ${serverId} AND user_id = ${userId} AND series_id IS NOT NULL
                ),
                ranked AS (
                  SELECT
                    items.id,
                    (1.0::float8 - ((items.embedding::vector(${dimsRaw})) <=> (${recentLit}::vector(${dimsRaw})))) AS similarity
                  FROM items
                  WHERE ${whereClause}
                  ORDER BY (items.embedding::vector(${dimsRaw})) <=> (${deltaLit}::vector(${dimsRaw})) ASC
                  LIMIT 4
                )
                SELECT
                  ${recommendationCardSqlColumns("i")},
                  r.similarity
                FROM ranked r
                JOIN items i ON i.server_id = ${serverId} AND i.id = r.id
                ORDER BY r.similarity DESC, i.id ASC
              `);

              return recRows.map((row) => ({
                item: mapRecommendationCardRow(row),
                similarity: Number(row.similarity),
              }));
            })().catch(() => []),
          ])
        : [[], []];

      const pullingTowardGenres = summarizeTopGenres(
        [...recentDrivers, ...pullRecommendations.map((r) => r.item)],
        3,
      );

      drift = {
        score: driftScore,
        windowDays: DRIFT_WINDOW_DAYS,
        recentItemCount: recentProfile.itemCount,
        pullingTowardGenres,
        recentDrivers,
        pullRecommendations,
      };
    }
  }

  return { eclecticism, drift };
}

/**
 * Cached taste-powered Wrapped insights for one user & year:
 * - Year Taste Eclecticism (Specialist <-> Omnivore)
 * - Year-over-Year Taste Shift (comparing year vs year - 1)
 * - Biggest Outlier Watch (engaged/finished watch farthest from year taste)
 */
export async function getWrappedTasteInsights({
  serverId,
  userId,
  year,
}: {
  serverId: number;
  userId: string;
  year: number;
}): Promise<WrappedTasteInsights | null> {
  "use cache";
  cacheTag("user-analytics");
  cacheTag(`wrapped-taste-${serverId}-${userId}-${year}`);
  const currentYear = new Date().getFullYear();
  if (year < currentYear) {
    cacheLife("days");
  } else {
    cacheLife("hours");
  }

  const yearStart = new Date(`${year}-01-01T00:00:00.000Z`);
  const yearEnd = new Date(`${year}-12-31T23:59:59.999Z`);
  const prevYear = year - 1;
  const prevYearStart = new Date(`${prevYear}-01-01T00:00:00.000Z`);
  const prevYearEnd = new Date(`${prevYear}-12-31T23:59:59.999Z`);

  const yearWindow: TasteProfileWindow = { start: yearStart, end: yearEnd };
  const prevYearWindow: TasteProfileWindow = {
    start: prevYearStart,
    end: prevYearEnd,
  };

  const [eclecticism, yearProfile, prevYearProfile] = await Promise.all([
    computeUserEclecticism({
      serverId,
      userId,
      now: yearEnd.getTime(),
      window: yearWindow,
      minItems: MIN_ITEMS_FOR_ECLECTICISM,
    }).catch(() => null),
    computeTasteProfile({
      database: db,
      serverId,
      userId,
      now: yearEnd.getTime(),
      window: yearWindow,
      minItems: MIN_ITEMS_FOR_DRIFT,
    }).catch(() => null),
    computeTasteProfile({
      database: db,
      serverId,
      userId,
      now: prevYearEnd.getTime(),
      window: prevYearWindow,
      minItems: MIN_ITEMS_FOR_DRIFT,
    }).catch(() => null),
  ]);

  if (!eclecticism && !yearProfile) {
    return null;
  }

  let yearOverYearShift: WrappedYearShiftResult | null = null;
  let outlierWatch: WrappedOutlierWatch | null = null;

  if (yearProfile?.embedding.some((v) => v !== 0)) {
    const dims = yearProfile.embedding.length;
    const dimsRaw = sql.raw(String(dims));
    const yearLit = toPgVectorLiteral(yearProfile.embedding);

    const hasPrevYear =
      prevYearProfile !== null &&
      prevYearProfile.embedding.length === dims &&
      prevYearProfile.embedding.some((v) => v !== 0);

    const towardVec = hasPrevYear
      ? subtractAndNormalize(yearProfile.embedding, prevYearProfile.embedding)
      : null;
    const awayVec = hasPrevYear
      ? subtractAndNormalize(prevYearProfile.embedding, yearProfile.embedding)
      : null;

    const [outlierRows, movedTowardItems, movedAwayItems] = await Promise.all([
      db
        .execute<
          RecommendationCardRawRow & {
            similarity: number;
            play_duration_seconds: number;
            episode_count: number;
          }
        >(sql`
          WITH per_item AS (
            SELECT
              COALESCE(s.series_id, s.item_id) AS title_id,
              (s.series_id IS NOT NULL) AS is_series,
              s.item_id,
              SUM(s.play_duration)::float8 AS play_dur,
              SUM(s.runtime_ticks)::float8 AS sum_rt,
              COUNT(s.runtime_ticks)::int AS cnt_rt
            FROM sessions s
            WHERE s.server_id = ${serverId}
              AND s.user_id = ${userId}
              AND s.play_duration IS NOT NULL
              AND COALESCE(s.series_id, s.item_id) IS NOT NULL
              AND s.start_time >= ${yearStart.toISOString()}::timestamptz
              AND s.start_time <= ${yearEnd.toISOString()}::timestamptz
            GROUP BY COALESCE(s.series_id, s.item_id), (s.series_id IS NOT NULL), s.item_id
          ),
          agg AS (
            SELECT
              title_id,
              is_series,
              COUNT(*)::int AS ep_count,
              SUM(play_dur)::float8 AS total_play,
              CASE WHEN SUM(cnt_rt) > 0 THEN SUM(sum_rt) / SUM(cnt_rt) ELSE 0.0::float8 END AS avg_rt
            FROM per_item
            GROUP BY title_id, is_series
          ),
          engaged AS (
            SELECT
              i.id,
              a.total_play AS play_duration_seconds,
              a.ep_count AS episode_count,
              (1.0::float8 - ((i.embedding::vector(${dimsRaw})) <=> (${yearLit}::vector(${dimsRaw}))))::float8 AS similarity
            FROM agg a
            JOIN items i
              ON i.server_id = ${serverId}
              AND i.id = a.title_id
              AND ((a.is_series AND i.type = 'Series') OR (NOT a.is_series AND i.type = 'Movie'))
              AND i.deleted_at IS NULL
              AND i.embedding IS NOT NULL
              AND i.embedding_bits IS NOT NULL
              AND bit_length(i.embedding_bits) = ${dimsRaw}
            WHERE (
              (
                i.type = 'Movie'
                AND COALESCE(i.runtime_ticks, 0) > 0
                AND a.total_play / (i.runtime_ticks::float8 / ${TICKS_PER_SECOND}::float8) >= 0.70
              )
              OR (
                i.type = 'Series'
                AND a.avg_rt > 0
                AND (
                  (a.ep_count >= 3 AND a.total_play / ((a.avg_rt / ${TICKS_PER_SECOND}::float8) * a.ep_count::float8) >= 0.50)
                  OR (a.ep_count >= 1 AND a.total_play / ((a.avg_rt / ${TICKS_PER_SECOND}::float8) * a.ep_count::float8) >= 0.75)
                )
              )
            )
          )
          SELECT
            ${recommendationCardSqlColumns("i")},
            e.similarity,
            e.play_duration_seconds,
            e.episode_count
          FROM engaged e
          JOIN items i ON i.server_id = ${serverId} AND i.id = e.id
          WHERE (SELECT COUNT(*) FROM engaged) >= ${MIN_ITEMS_FOR_ECLECTICISM}::int
          ORDER BY e.similarity ASC, e.play_duration_seconds DESC
          LIMIT 1
        `)
        .catch(() => []),
      towardVec
        ? getWatchedTitlesAlongDirection({
            serverId,
            userId,
            window: yearWindow,
            directionVector: towardVec,
            limit: 3,
          }).catch(() => [])
        : Promise.resolve([]),
      awayVec
        ? getWatchedTitlesAlongDirection({
            serverId,
            userId,
            window: prevYearWindow,
            directionVector: awayVec,
            limit: 3,
          }).catch(() => [])
        : Promise.resolve([]),
    ]);

    const outlierRow = outlierRows[0];
    if (outlierRow) {
      outlierWatch = {
        item: mapRecommendationCardRow(outlierRow),
        similarity: Number(outlierRow.similarity),
        playDurationSeconds: Number(outlierRow.play_duration_seconds),
        episodeCount: Number(outlierRow.episode_count),
      };
    }

    if (hasPrevYear) {
      const cosine = dotProduct(
        yearProfile.embedding,
        prevYearProfile.embedding,
      );
      const driftScore = computeTasteDriftScore(cosine);
      if (driftScore !== null) {
        yearOverYearShift = {
          previousYear: prevYear,
          driftScore,
          movedTowardGenres: summarizeTopGenres(movedTowardItems, 3),
          movedAwayGenres: summarizeTopGenres(movedAwayItems, 3),
          movedTowardItems,
          movedAwayItems,
        };
      }
    }
  }

  return {
    eclecticism,
    yearItemCount: yearProfile?.itemCount ?? eclecticism?.itemCount ?? 0,
    yearOverYearShift,
    outlierWatch,
  };
}
