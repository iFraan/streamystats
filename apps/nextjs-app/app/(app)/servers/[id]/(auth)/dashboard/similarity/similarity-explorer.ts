import { getTasteSimilarityBadge } from "@/app/(app)/servers/[id]/(auth)/library/[itemId]/taste-similarity";
import { formatTasteMatchPercent } from "@/lib/taste-similarity";

export type SimilarityExplorerSortOrder = "asc" | "desc";
export type SimilarityExplorerType = "all" | "Movie" | "Series";
export type SimilarityExplorerWatched = "all" | "watched" | "unwatched";
export type ComfortZonePresetId =
  | "all"
  | "safe"
  | "stretch"
  | "wildcard"
  | "custom";

export interface ComfortZonePreset {
  id: Exclude<ComfortZonePresetId, "custom">;
  label: string;
  description: string;
  minMatch: number;
  maxMatch: number;
  minRating: number | null;
}

export const COMFORT_ZONE_PRESETS: readonly ComfortZonePreset[] = [
  {
    id: "all",
    label: "All",
    description: "Every embedded title across the full similarity range",
    minMatch: 0,
    maxMatch: 100,
    minRating: null,
  },
  {
    id: "safe",
    label: "Safe Bets",
    description: "High-confidence picks squarely inside your taste",
    minMatch: 75,
    maxMatch: 100,
    minRating: null,
  },
  {
    id: "stretch",
    label: "Stretch Zone",
    description: "Well-rated titles adjacent to your usual taste",
    minMatch: 35,
    maxMatch: 70,
    minRating: 7,
  },
  {
    id: "wildcard",
    label: "Wildcards",
    description: "Highly rated picks far outside your usual comfort zone",
    minMatch: 0,
    maxMatch: 35,
    minRating: 7,
  },
];

export type ComfortZoneId = "wildcard" | "stretch" | "safe";

export interface ComfortZone {
  id: ComfortZoneId;
  label: string;
  hint: string;
  minMatch: number;
  maxMatch: number;
}

/**
 * Contiguous bands along the 0-100 match scale. They follow the preset
 * boundaries so the slider track can show where a custom range sits.
 */
export const COMFORT_ZONES: readonly ComfortZone[] = [
  {
    id: "wildcard",
    label: "Wildcard",
    hint: "Far outside the usual taste",
    minMatch: 0,
    maxMatch: 35,
  },
  {
    id: "stretch",
    label: "Stretch",
    hint: "Adjacent to the usual taste",
    minMatch: 35,
    maxMatch: 75,
  },
  {
    id: "safe",
    label: "Safe Bet",
    hint: "Squarely inside the usual taste",
    minMatch: 75,
    maxMatch: 100,
  },
];

export function getComfortZoneForMatch(matchPercent: number): ComfortZone {
  const clamped = Number.isFinite(matchPercent)
    ? Math.max(0, Math.min(100, matchPercent))
    : 0;
  const zone = COMFORT_ZONES.find(
    (candidate) => clamped < candidate.maxMatch || candidate.maxMatch === 100,
  );
  return zone ?? COMFORT_ZONES[0];
}

/**
 * Zones a selected range reaches into. A range that only touches a zone at
 * its boundary does not count, so 35-70 reads as Stretch alone.
 */
export function getComfortZonesInRange({
  minMatch,
  maxMatch,
}: {
  minMatch: number;
  maxMatch: number;
}): ComfortZone[] {
  const low = Math.max(0, Math.min(100, Math.min(minMatch, maxMatch)));
  const high = Math.max(0, Math.min(100, Math.max(minMatch, maxMatch)));
  if (low === high) {
    return [getComfortZoneForMatch(low)];
  }
  return COMFORT_ZONES.filter(
    (zone) => low < zone.maxMatch && high > zone.minMatch,
  );
}

export interface SimilarityExplorerSearchParams {
  page?: string;
  search?: string;
  sort_order?: string;
  type?: string;
  watched?: string;
  userId?: string;
  min_match?: string;
  max_match?: string;
  min_rating?: string;
}

export interface NormalizedSimilarityExplorerParams {
  page: number;
  search: string;
  sortOrder: SimilarityExplorerSortOrder;
  type: SimilarityExplorerType;
  watched: SimilarityExplorerWatched;
  requestedUserId: string | undefined;
  minMatch: number;
  maxMatch: number;
  minRating: number | null;
}

function isSimilarityExplorerType(
  value: string | undefined,
): value is SimilarityExplorerType {
  return value === "Movie" || value === "Series";
}

function isSimilarityExplorerWatched(
  value: string | undefined,
): value is SimilarityExplorerWatched {
  return value === "watched" || value === "unwatched";
}

function parsePercentParam(
  value: string | undefined,
  fallback: number,
): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(100, parsed));
}

function parseMinRatingParam(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10) return null;
  return Math.round(parsed * 10) / 10;
}

export function normalizeSimilarityExplorerParams(
  params: SimilarityExplorerSearchParams,
): NormalizedSimilarityExplorerParams {
  const parsedPage = Number.parseInt(params.page ?? "", 10);
  const rawMin = parsePercentParam(params.min_match, 0);
  const rawMax = parsePercentParam(params.max_match, 100);
  const minMatch = Math.min(rawMin, rawMax);
  const maxMatch = Math.max(rawMin, rawMax);

  return {
    page: Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    search: params.search?.trim() ?? "",
    sortOrder: params.sort_order === "asc" ? "asc" : "desc",
    type: isSimilarityExplorerType(params.type) ? params.type : "all",
    watched: isSimilarityExplorerWatched(params.watched)
      ? params.watched
      : "all",
    requestedUserId: params.userId || undefined,
    minMatch,
    maxMatch,
    minRating: parseMinRatingParam(params.min_rating),
  };
}

export function detectComfortZonePreset({
  minMatch,
  maxMatch,
  minRating,
}: {
  minMatch: number;
  maxMatch: number;
  minRating: number | null;
}): ComfortZonePresetId {
  for (const preset of COMFORT_ZONE_PRESETS) {
    if (
      preset.minMatch === minMatch &&
      preset.maxMatch === maxMatch &&
      preset.minRating === minRating
    ) {
      return preset.id;
    }
  }
  return "custom";
}

export function resolveSimilarityExplorerUserId({
  currentUserId,
  isAdmin,
  requestedUserId,
  serverUserIds,
}: {
  currentUserId: string;
  isAdmin: boolean;
  requestedUserId: string | undefined;
  serverUserIds: string[];
}): string {
  if (isAdmin && requestedUserId && serverUserIds.includes(requestedUserId)) {
    return requestedUserId;
  }

  return currentUserId;
}

export function formatSimilarityPercentage(similarity: number): string {
  return `${formatTasteMatchPercent(similarity)}%`;
}

export function getSimilarityExplorerBadge(similarity: number) {
  const badge = getTasteSimilarityBadge(similarity);

  return {
    className: badge?.className ?? "",
    label: formatSimilarityPercentage(similarity),
  };
}
