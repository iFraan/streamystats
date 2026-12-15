import { items } from "@streamystats/database/schema";
import { sql } from "drizzle-orm";

// Lives outside the "use server" modules because those may only export async functions.
export const recommendationItemCardSelect = {
  id: items.id,
  name: items.name,
  type: items.type,
  productionYear: items.productionYear,
  runtimeTicks: items.runtimeTicks,
  genres: items.genres,
  communityRating: items.communityRating,
  primaryImageTag: items.primaryImageTag,
  primaryImageThumbTag: items.primaryImageThumbTag,
  primaryImageLogoTag: items.primaryImageLogoTag,
  backdropImageTags: items.backdropImageTags,
  seriesId: items.seriesId,
  seriesPrimaryImageTag: items.seriesPrimaryImageTag,
  parentBackdropItemId: items.parentBackdropItemId,
  parentBackdropImageTags: items.parentBackdropImageTags,
  parentThumbItemId: items.parentThumbItemId,
  parentThumbImageTag: items.parentThumbImageTag,
} as const;

export interface RecommendationCardItem {
  id: string;
  name: string;
  type: string | null;
  productionYear: number | null;
  runtimeTicks: number | null;
  genres: string[] | null;
  communityRating: number | null;
  primaryImageTag: string | null;
  primaryImageThumbTag: string | null;
  primaryImageLogoTag: string | null;
  backdropImageTags: string[] | null;
  seriesId: string | null;
  seriesPrimaryImageTag: string | null;
  parentBackdropItemId: string | null;
  parentBackdropImageTags: string[] | null;
  parentThumbItemId: string | null;
  parentThumbImageTag: string | null;
}

export type RecommendationCardRawRow = {
  card_id: string;
  card_name: string;
  card_type: string | null;
  card_production_year: number | null;
  card_runtime_ticks: string | number | null;
  card_genres: string[] | null;
  card_community_rating: string | number | null;
  card_primary_image_tag: string | null;
  card_primary_image_thumb_tag: string | null;
  card_primary_image_logo_tag: string | null;
  card_backdrop_image_tags: string[] | null;
  card_series_id: string | null;
  card_series_primary_image_tag: string | null;
  card_parent_backdrop_item_id: string | null;
  card_parent_backdrop_image_tags: string[] | null;
  card_parent_thumb_item_id: string | null;
  card_parent_thumb_image_tag: string | null;
};

export function recommendationCardSqlColumns(alias: string) {
  const a = sql.raw(alias);
  return sql`
    ${a}.id AS card_id,
    ${a}.name AS card_name,
    ${a}.type AS card_type,
    ${a}.production_year AS card_production_year,
    ${a}.runtime_ticks AS card_runtime_ticks,
    ${a}.genres AS card_genres,
    ${a}.community_rating AS card_community_rating,
    ${a}.primary_image_tag AS card_primary_image_tag,
    ${a}.primary_image_thumb_tag AS card_primary_image_thumb_tag,
    ${a}.primary_image_logo_tag AS card_primary_image_logo_tag,
    ${a}.backdrop_image_tags AS card_backdrop_image_tags,
    ${a}.series_id AS card_series_id,
    ${a}.series_primary_image_tag AS card_series_primary_image_tag,
    ${a}.parent_backdrop_item_id AS card_parent_backdrop_item_id,
    ${a}.parent_backdrop_image_tags AS card_parent_backdrop_image_tags,
    ${a}.parent_thumb_item_id AS card_parent_thumb_item_id,
    ${a}.parent_thumb_image_tag AS card_parent_thumb_image_tag
  `;
}

export function mapRecommendationCardRow(
  row: RecommendationCardRawRow,
): RecommendationCardItem {
  return {
    id: row.card_id,
    name: row.card_name,
    type: row.card_type,
    productionYear:
      row.card_production_year !== null
        ? Number(row.card_production_year)
        : null,
    runtimeTicks:
      row.card_runtime_ticks !== null ? Number(row.card_runtime_ticks) : null,
    genres: row.card_genres,
    communityRating:
      row.card_community_rating !== null
        ? Number(row.card_community_rating)
        : null,
    primaryImageTag: row.card_primary_image_tag,
    primaryImageThumbTag: row.card_primary_image_thumb_tag,
    primaryImageLogoTag: row.card_primary_image_logo_tag,
    backdropImageTags: row.card_backdrop_image_tags,
    seriesId: row.card_series_id,
    seriesPrimaryImageTag: row.card_series_primary_image_tag,
    parentBackdropItemId: row.card_parent_backdrop_item_id,
    parentBackdropImageTags: row.card_parent_backdrop_image_tags,
    parentThumbItemId: row.card_parent_thumb_item_id,
    parentThumbImageTag: row.card_parent_thumb_image_tag,
  };
}
