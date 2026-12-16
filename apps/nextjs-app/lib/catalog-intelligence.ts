export type CatalogIntelligenceType = "all" | "Movie" | "Series";

/**
 * Raw debiased cosine similarity corresponding to ~65% on the calibrated
 * display curve (`2.3 * 0.43^1.5 ≈ 0.648`), used to count how many active
 * users on the server would meaningfully enjoy an unwatched title.
 */
export const INTERESTED_USER_MIN_SIMILARITY = 0.43;

export interface GenreGapEntry {
  genre: string;
  craveCount: number;
  oversupplyCount: number;
  catalogShare: number;
  netScore: number;
}

export interface AlignmentSummary {
  label: string;
  description: string;
  badgeClassName: string;
}

export function normalizeCatalogIntelligenceType(
  value: string | undefined,
): CatalogIntelligenceType {
  if (value === "Movie" || value === "Series") {
    return value;
  }
  return "all";
}

export function formatStorageBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) {
    return "—";
  }

  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }

  const decimals = unitIndex >= 3 ? 1 : unitIndex >= 2 ? 0 : 0;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}

export function classifyAudienceAlignment(
  cosineSimilarity: number | null,
): AlignmentSummary {
  if (cosineSimilarity === null || !Number.isFinite(cosineSimilarity)) {
    return {
      label: "Unavailable",
      description: "Catalog statistics are not yet populated for this server.",
      badgeClassName: "bg-muted text-muted-foreground",
    };
  }

  if (cosineSimilarity >= 0.7) {
    return {
      label: "Closely Aligned",
      description:
        "Active viewers watch broadly across what your library is stocked with.",
      badgeClassName:
        "bg-emerald-600/20 text-emerald-400 border-emerald-600/40",
    };
  }

  if (cosineSimilarity >= 0.4) {
    return {
      label: "Moderate Drift",
      description:
        "Your audience leans toward distinct niches relative to the full catalog.",
      badgeClassName: "bg-blue-600/20 text-blue-400 border-blue-600/40",
    };
  }

  return {
    label: "Strong Specialization",
    description:
      "Viewers concentrate heavily on specific corners of your library compared to its overall average.",
    badgeClassName: "bg-amber-600/20 text-amber-400 border-amber-600/40",
  };
}

/**
 * Compare genre frequencies between items closest to `(audience - catalog)` and
 * items closest to `(catalog - audience)` to surface concrete demand vs.
 * oversupply labels for admins.
 */
export function buildGenreGapSummary({
  craveItemGenres,
  oversupplyItemGenres,
  catalogGenreCounts,
  totalCatalogItems,
  limit = 6,
}: {
  craveItemGenres: Array<string[] | null>;
  oversupplyItemGenres: Array<string[] | null>;
  catalogGenreCounts: ReadonlyMap<string, number>;
  totalCatalogItems: number;
  limit?: number;
}): {
  cravedGenres: GenreGapEntry[];
  oversuppliedGenres: GenreGapEntry[];
} {
  const craveCounts = new Map<string, number>();
  for (const genres of craveItemGenres) {
    if (!genres) continue;
    for (const genre of new Set(genres)) {
      craveCounts.set(genre, (craveCounts.get(genre) ?? 0) + 1);
    }
  }

  const oversupplyCounts = new Map<string, number>();
  for (const genres of oversupplyItemGenres) {
    if (!genres) continue;
    for (const genre of new Set(genres)) {
      oversupplyCounts.set(genre, (oversupplyCounts.get(genre) ?? 0) + 1);
    }
  }

  const allGenres = new Set([
    ...craveCounts.keys(),
    ...oversupplyCounts.keys(),
  ]);
  const craveTotal = Math.max(1, craveItemGenres.length);
  const oversupplyTotal = Math.max(1, oversupplyItemGenres.length);
  const safeCatalogTotal = Math.max(1, totalCatalogItems);

  const entries: GenreGapEntry[] = [];
  for (const genre of allGenres) {
    const craveCount = craveCounts.get(genre) ?? 0;
    const oversupplyCount = oversupplyCounts.get(genre) ?? 0;
    const catalogCount = catalogGenreCounts.get(genre) ?? 0;
    const netScore =
      craveCount / craveTotal - oversupplyCount / oversupplyTotal;

    entries.push({
      genre,
      craveCount,
      oversupplyCount,
      catalogShare: catalogCount / safeCatalogTotal,
      netScore,
    });
  }

  const cravedGenres = entries
    .filter((entry) => entry.craveCount > 0 && entry.netScore > 0)
    .sort((a, b) => b.netScore - a.netScore || b.craveCount - a.craveCount)
    .slice(0, limit);

  const oversuppliedGenres = entries
    .filter((entry) => entry.oversupplyCount > 0 && entry.netScore < 0)
    .sort(
      (a, b) =>
        a.netScore - b.netScore || b.oversupplyCount - a.oversupplyCount,
    )
    .slice(0, limit);

  return { cravedGenres, oversuppliedGenres };
}
