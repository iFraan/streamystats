import "server-only";

import { db, type TasteProfileWindow } from "@streamystats/database";
import { type SQL, sql } from "drizzle-orm";
import { groupBecauseYouWatched } from "@/lib/because-you-watched";
import {
  mapRecommendationCardRow,
  type RecommendationCardItem,
  type RecommendationCardRawRow,
  recommendationCardSqlColumns,
} from "./recommendation-card";

/** A title watched for less than this is a bounce, not a reason to recommend anything. */
const MIN_SOURCE_PLAY_SECONDS = 20 * 60;

const SOURCES_PER_RECOMMENDATION = 3;

/**
 * Number of closest watched titles kept per recommendation from the inline
 * binary-quantized Hamming scan before exact float32 cosine reranking.
 */
const BINARY_SHORTLIST_LIMIT = 12;

/**
 * For each recommended item, the titles from the user's history that sit
 * closest to it in embedding space: the "because you watched" explanation.
 */
export async function getBecauseYouWatched({
  serverId,
  userId,
  itemIds,
  timeWindow,
  libraryExclusion,
}: {
  serverId: number;
  userId: string;
  itemIds: string[];
  timeWindow?: TasteProfileWindow;
  libraryExclusion?: SQL;
}): Promise<Map<string, RecommendationCardItem[]>> {
  if (itemIds.length === 0) {
    return new Map();
  }

  const sessionConditions: SQL[] = [
    sql`s.server_id = ${serverId}`,
    sql`s.user_id = ${userId}`,
    sql`s.play_duration IS NOT NULL`,
    sql`COALESCE(s.series_id, s.item_id) IS NOT NULL`,
  ];
  if (timeWindow?.start) {
    sessionConditions.push(
      sql`s.start_time >= ${timeWindow.start.toISOString()}::timestamptz`,
    );
  }
  if (timeWindow?.end) {
    sessionConditions.push(
      sql`s.start_time <= ${timeWindow.end.toISOString()}::timestamptz`,
    );
  }
  const sessionWhere = sql.join(sessionConditions, sql` AND `);

  const watchedItemConditions: SQL[] = [
    sql`items.server_id = ${serverId}`,
    sql`items.type IN ('Movie', 'Series')`,
    sql`items.deleted_at IS NULL`,
    sql`items.embedding_bits IS NOT NULL`,
  ];
  if (libraryExclusion) {
    // `itemLibraryExclusion` references the unaliased `items` table by name.
    watchedItemConditions.push(libraryExclusion);
  }
  const watchedItemWhere = sql.join(watchedItemConditions, sql` AND `);

  const itemIdList = sql`ARRAY[${sql.join(
    itemIds.map((id) => sql`${id}`),
    sql`, `,
  )}]::text[]`;

  // Stage 1 shortlists watched titles using inline binary-quantized bit
  // vectors (192B for 1536D, zero TOAST reads on non-shortlisted history).
  // Stage 2 groups the shortlist by distinct source ID so each shortlisted
  // vector is detoasted and normalized once, then fetches card columns only
  // for the winning top-3 sources per recommendation in the same round-trip.
  const rows = await db.execute<
    RecommendationCardRawRow & {
      recommendationId: string;
      sourceId: string;
      similarity: number;
    }
  >(sql`
    WITH rec_ids AS MATERIALIZED (
      SELECT DISTINCT unnest(${itemIdList}) AS id
    ),
    watched_titles AS MATERIALIZED (
      SELECT COALESCE(s.series_id, s.item_id) AS id
      FROM sessions s
      WHERE ${sessionWhere}
      GROUP BY COALESCE(s.series_id, s.item_id)
      HAVING SUM(s.play_duration) >= ${MIN_SOURCE_PLAY_SECONDS}
    ),
    watched_bits AS MATERIALIZED (
      SELECT
        items.id,
        items.embedding_bits AS bits,
        bit_length(items.embedding_bits)::int AS dims
      FROM watched_titles wt
      JOIN items ON items.id = wt.id
      WHERE ${watchedItemWhere}
    ),
    rec_vecs AS MATERIALIZED (
      SELECT
        i.id,
        i.embedding_bits AS bits,
        bit_length(i.embedding_bits)::int AS dims,
        l2_normalize(i.embedding) AS emb
      FROM rec_ids r
      JOIN items i ON i.server_id = ${serverId} AND i.id = r.id
      WHERE i.embedding_bits IS NOT NULL
        AND i.embedding IS NOT NULL
    ),
    shortlist AS MATERIALIZED (
      SELECT r.id AS rec_id, s.id AS src_id
      FROM rec_vecs r
      CROSS JOIN LATERAL (
        SELECT w.id
        FROM watched_bits w
        WHERE w.id <> r.id AND w.dims = r.dims
        ORDER BY (w.bits <~> r.bits), w.id
        LIMIT ${BINARY_SHORTLIST_LIMIT}
      ) s
    ),
    shortlist_by_src AS MATERIALIZED (
      SELECT src_id, array_agg(rec_id) AS rec_ids
      FROM shortlist
      GROUP BY src_id
    ),
    src_vecs AS MATERIALIZED (
      SELECT
        d.src_id,
        d.rec_ids,
        l2_normalize(i.embedding) AS emb
      FROM shortlist_by_src d
      JOIN items i ON i.server_id = ${serverId} AND i.id = d.src_id
      WHERE i.embedding_bits IS NOT NULL
        AND i.embedding IS NOT NULL
    ),
    scored AS (
      SELECT
        rv.id AS "recommendationId",
        sv.src_id AS "sourceId",
        -(rv.emb <#> sv.emb) AS similarity,
        ROW_NUMBER() OVER (
          PARTITION BY rv.id
          ORDER BY (rv.emb <#> sv.emb), sv.src_id
        ) AS rn
      FROM src_vecs sv
      CROSS JOIN LATERAL (
        SELECT r.id, r.emb
        FROM rec_vecs r
        WHERE r.id = ANY(sv.rec_ids)
      ) rv
    ),
    top_matches AS MATERIALIZED (
      SELECT "recommendationId", "sourceId", similarity
      FROM scored
      WHERE rn <= ${SOURCES_PER_RECOMMENDATION}
    )
    SELECT
      m."recommendationId",
      m."sourceId",
      m.similarity,
      ${recommendationCardSqlColumns("i")}
    FROM top_matches m
    JOIN items i ON i.server_id = ${serverId} AND i.id = m."sourceId"
  `);

  if (rows.length === 0) {
    return new Map();
  }

  const cardsById = new Map<string, RecommendationCardItem>();
  for (const row of rows) {
    if (!cardsById.has(row.card_id)) {
      cardsById.set(row.card_id, mapRecommendationCardRow(row));
    }
  }

  return groupBecauseYouWatched({
    matches: rows.map((row) => ({
      recommendationId: row.recommendationId,
      sourceId: row.sourceId,
      similarity: Number(row.similarity),
    })),
    cards: [...cardsById.values()],
    perRecommendation: SOURCES_PER_RECOMMENDATION,
  });
}
