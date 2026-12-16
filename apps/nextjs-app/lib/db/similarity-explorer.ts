"use server";

import "server-only";

import { db, type Item } from "@streamystats/database";
import { type SQL, sql } from "drizzle-orm";
import type {
  SimilarityExplorerSortOrder,
  SimilarityExplorerType,
  SimilarityExplorerWatched,
} from "@/app/(app)/servers/[id]/(auth)/dashboard/similarity/similarity-explorer";
import { similarityPercentRangeToDistanceBounds } from "@/lib/taste-similarity";
import { getStatisticsExclusions } from "./exclusions";

const PER_PAGE = 20;

export type SimilarityExplorerCardItem = Pick<
  Item,
  | "id"
  | "name"
  | "type"
  | "productionYear"
  | "communityRating"
  | "primaryImageTag"
  | "primaryImageThumbTag"
  | "primaryImageLogoTag"
  | "backdropImageTags"
  | "seriesId"
  | "seriesPrimaryImageTag"
  | "parentBackdropItemId"
  | "parentBackdropImageTags"
  | "parentThumbItemId"
  | "parentThumbImageTag"
  | "imageBlurHashes"
>;

type SimilarityExplorerRawRow = {
  id: string;
  name: string;
  type: string;
  production_year: number | null;
  community_rating: number | null;
  primary_image_tag: string | null;
  primary_image_thumb_tag: string | null;
  primary_image_logo_tag: string | null;
  backdrop_image_tags: string[] | null;
  series_id: string | null;
  series_primary_image_tag: string | null;
  parent_backdrop_item_id: string | null;
  parent_backdrop_image_tags: string[] | null;
  parent_thumb_item_id: string | null;
  parent_thumb_image_tag: string | null;
  image_blur_hashes: Item["imageBlurHashes"];
  similarity: number;
  watched: boolean;
};

export interface SimilarityExplorerItem {
  item: SimilarityExplorerCardItem;
  similarity: number;
  watched: boolean;
}

export interface SimilarityExplorerResponse {
  data: SimilarityExplorerItem[];
  hasEmbeddedItems: boolean;
  page: number;
  perPage: number;
  status: "ready" | "missing-profile";
  totalItems: number;
  totalPages: number;
}

function emptyResponse({
  page,
  status,
}: {
  page: number;
  status: SimilarityExplorerResponse["status"];
}): SimilarityExplorerResponse {
  return {
    data: [],
    hasEmbeddedItems: false,
    page,
    perPage: PER_PAGE,
    status,
    totalItems: 0,
    totalPages: 0,
  };
}

function mapExplorerRow(row: SimilarityExplorerRawRow): SimilarityExplorerItem {
  return {
    item: {
      id: row.id,
      name: row.name,
      type: row.type,
      productionYear: row.production_year,
      communityRating:
        row.community_rating !== null ? Number(row.community_rating) : null,
      primaryImageTag: row.primary_image_tag,
      primaryImageThumbTag: row.primary_image_thumb_tag,
      primaryImageLogoTag: row.primary_image_logo_tag,
      backdropImageTags: row.backdrop_image_tags,
      seriesId: row.series_id,
      seriesPrimaryImageTag: row.series_primary_image_tag,
      parentBackdropItemId: row.parent_backdrop_item_id,
      parentBackdropImageTags: row.parent_backdrop_image_tags,
      parentThumbItemId: row.parent_thumb_item_id,
      parentThumbImageTag: row.parent_thumb_image_tag,
      imageBlurHashes: row.image_blur_hashes,
    },
    similarity: Number(row.similarity),
    watched: Boolean(row.watched),
  };
}

export async function getSimilarityExplorerItems({
  serverId,
  userId,
  viewerUserId,
  page,
  search,
  sortOrder,
  type,
  watched,
  minMatch = 0,
  maxMatch = 100,
  minRating = null,
}: {
  serverId: number;
  userId: string;
  viewerUserId?: string;
  page: number;
  search: string;
  sortOrder: SimilarityExplorerSortOrder;
  type: SimilarityExplorerType;
  watched: SimilarityExplorerWatched;
  minMatch?: number;
  maxMatch?: number;
  minRating?: number | null;
}): Promise<SimilarityExplorerResponse> {
  const [profileDimRows, { itemLibraryExclusion }] = await Promise.all([
    db.execute<{ dims: number }>(sql`
      SELECT vector_dims(embedding)::int AS dims
      FROM user_embeddings
      WHERE server_id = ${serverId}
        AND user_id = ${userId}
        AND vector_norm(embedding) > 0
      LIMIT 1
    `),
    getStatisticsExclusions(serverId, viewerUserId),
  ]);

  const dims = profileDimRows[0]?.dims;
  if (typeof dims !== "number" || dims <= 0) {
    return emptyResponse({ page, status: "missing-profile" });
  }

  const dimsRaw = sql.raw(String(dims));
  const queryVectorSql = sql`(SELECT embedding::vector(${dimsRaw}) FROM user_embeddings WHERE server_id = ${serverId} AND user_id = ${userId} LIMIT 1)`;
  const distanceExpr = sql`(items.embedding::vector(${dimsRaw})) <=> (${queryVectorSql})`;
  const safeCountDistanceExpr = sql`CASE WHEN items.embedding IS NOT NULL AND bit_length(items.embedding_bits) = ${dimsRaw} THEN (items.embedding::vector(${dimsRaw})) <=> (${queryVectorSql}) END`;
  const { minDistance, maxDistance } = similarityPercentRangeToDistanceBounds({
    minMatch,
    maxMatch,
  });
  const orderBy =
    sortOrder === "asc" ? sql`${distanceExpr} DESC` : sql`${distanceExpr} ASC`;
  const offset = (page - 1) * PER_PAGE;

  // Materialize watched IDs once per query so both the HNSW streaming scan and
  // the count query use an O(1) Hashed SubPlan instead of per-row EXISTS loops
  // or a Merge Anti Join that drains hnsw.iterative_scan.
  const watchedSources: SQL[] = [
    sql`SELECT item_id AS id FROM sessions WHERE server_id = ${serverId} AND user_id = ${userId} AND item_id IS NOT NULL`,
  ];
  if (type !== "Movie") {
    watchedSources.push(
      sql`SELECT series_id AS id FROM sessions WHERE server_id = ${serverId} AND user_id = ${userId} AND series_id IS NOT NULL`,
    );
  }
  const watchedUnionSql = sql.join(watchedSources, sql` UNION `);
  const isWatchedSql = sql`(items.id = ANY (SELECT id FROM watched_ids))`;

  // Match the partial HNSW index predicate (`embedding IS NOT NULL AND
  // vector_dims(embedding) = N`) while skipping zero vectors via inline bits.
  const pageConditions: SQL[] = [
    sql`items.server_id = ${serverId}`,
    type === "all"
      ? sql`items.type IN ('Movie', 'Series')`
      : sql`items.type = ${type}`,
    sql`items.deleted_at IS NULL`,
    sql`items.embedding IS NOT NULL`,
    sql`items.embedding_bits IS NOT NULL`,
    sql`vector_dims(items.embedding) = ${dimsRaw}`,
  ];
  if (itemLibraryExclusion) {
    pageConditions.push(itemLibraryExclusion);
  }
  if (search) {
    pageConditions.push(sql`items.name ILIKE ${`%${search}%`}`);
  }
  if (watched === "watched") {
    pageConditions.push(isWatchedSql);
  } else if (watched === "unwatched") {
    pageConditions.push(sql`NOT ${isWatchedSql}`);
  }
  if (minDistance !== null) {
    pageConditions.push(sql`${distanceExpr} >= ${minDistance}::float8`);
  }
  if (maxDistance !== null) {
    pageConditions.push(sql`${distanceExpr} <= ${maxDistance}::float8`);
  }
  if (minRating !== null) {
    pageConditions.push(sql`items.community_rating >= ${minRating}::float8`);
  }
  const pageWhere = sql.join(pageConditions, sql` AND `);

  const baseCountConditions: SQL[] = [
    sql`items.server_id = ${serverId}`,
    sql`items.type IN ('Movie', 'Series')`,
    sql`items.deleted_at IS NULL`,
    sql`items.embedding_bits IS NOT NULL`,
    sql`bit_length(items.embedding_bits) = ${dimsRaw}`,
  ];
  if (itemLibraryExclusion) {
    baseCountConditions.push(itemLibraryExclusion);
  }
  const baseCountWhere = sql.join(baseCountConditions, sql` AND `);

  const filterPredicates: SQL[] = [];
  if (type !== "all") {
    filterPredicates.push(sql`items.type = ${type}`);
  }
  if (search) {
    filterPredicates.push(sql`items.name ILIKE ${`%${search}%`}`);
  }
  if (watched === "watched") {
    filterPredicates.push(isWatchedSql);
  } else if (watched === "unwatched") {
    filterPredicates.push(sql`NOT ${isWatchedSql}`);
  }
  if (minDistance !== null) {
    filterPredicates.push(
      sql`(${safeCountDistanceExpr}) >= ${minDistance}::float8`,
    );
  }
  if (maxDistance !== null) {
    filterPredicates.push(
      sql`(${safeCountDistanceExpr}) <= ${maxDistance}::float8`,
    );
  }
  if (minRating !== null) {
    filterPredicates.push(sql`items.community_rating >= ${minRating}::float8`);
  }
  const filteredCountExpr =
    filterPredicates.length > 0
      ? sql`COUNT(*) FILTER (WHERE ${sql.join(filterPredicates, sql` AND `)})::int`
      : sql`COUNT(*)::int`;

  const watchedSelectSql =
    watched === "watched"
      ? sql`TRUE`
      : watched === "unwatched"
        ? sql`FALSE`
        : isWatchedSql;

  const [rows, countRows] = await Promise.all([
    db.execute<SimilarityExplorerRawRow>(sql`
      WITH watched_ids AS MATERIALIZED (
        ${watchedUnionSql}
      )
      SELECT
        items.id,
        items.name,
        items.type,
        items.production_year,
        items.community_rating,
        items.primary_image_tag,
        items.primary_image_thumb_tag,
        items.primary_image_logo_tag,
        items.backdrop_image_tags,
        items.series_id,
        items.series_primary_image_tag,
        items.parent_backdrop_item_id,
        items.parent_backdrop_image_tags,
        items.parent_thumb_item_id,
        items.parent_thumb_image_tag,
        items.image_blur_hashes,
        (1.0::float8 - (${distanceExpr}))::float8 AS similarity,
        ${watchedSelectSql} AS watched
      FROM items
      WHERE ${pageWhere}
      ORDER BY ${orderBy}
      LIMIT ${PER_PAGE}
      OFFSET ${offset}
    `),
    watched === "all"
      ? db.execute<{ total_items: number; embedded_items: number }>(sql`
          SELECT
            ${filteredCountExpr} AS total_items,
            COUNT(*)::int AS embedded_items
          FROM items
          WHERE ${baseCountWhere}
        `)
      : db.execute<{ total_items: number; embedded_items: number }>(sql`
          WITH watched_ids AS MATERIALIZED (
            ${watchedUnionSql}
          )
          SELECT
            ${filteredCountExpr} AS total_items,
            COUNT(*)::int AS embedded_items
          FROM items
          WHERE ${baseCountWhere}
        `),
  ]);

  const totalItems = Number(countRows[0]?.total_items ?? 0);
  const embeddedItems = Number(countRows[0]?.embedded_items ?? 0);

  return {
    data: rows.map(mapExplorerRow),
    hasEmbeddedItems: embeddedItems > 0,
    page,
    perPage: PER_PAGE,
    status: "ready",
    totalItems,
    totalPages: Math.ceil(totalItems / PER_PAGE),
  };
}
