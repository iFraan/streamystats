export const MIN_ITEMS_FOR_ECLECTICISM = 5;
export const MIN_ITEMS_FOR_DRIFT = 3;
export const DRIFT_WINDOW_DAYS = 60;

export type EclecticismTier =
  | "specialist"
  | "curated"
  | "explorer"
  | "omnivore";
export type TasteDriftTier = "steady" | "shifting" | "new-era";

export interface EclecticismBadge {
  tier: EclecticismTier;
  label: string;
  scorePercent: number;
  description: string;
  badgeClassName: string;
}

export interface TasteDriftBadge {
  tier: TasteDriftTier;
  label: string;
  driftPercent: number;
  description: string;
  badgeClassName: string;
}

export interface TasteSpectrumStop<Tier extends string> {
  tier: Tier;
  label: string;
  /** Exclusive upper score bound of the tier, on the 0-1 scale. */
  upperBound: number;
}

export const ECLECTICISM_SPECTRUM: readonly TasteSpectrumStop<EclecticismTier>[] =
  [
    { tier: "specialist", label: "Specialist", upperBound: 0.58 },
    { tier: "curated", label: "Curated", upperBound: 0.72 },
    { tier: "explorer", label: "Explorer", upperBound: 0.84 },
    { tier: "omnivore", label: "Omnivore", upperBound: 1 },
  ];

export const TASTE_DRIFT_SPECTRUM: readonly TasteSpectrumStop<TasteDriftTier>[] =
  [
    { tier: "steady", label: "Steady", upperBound: 0.18 },
    { tier: "shifting", label: "Mild Shift", upperBound: 0.36 },
    { tier: "new-era", label: "New Era", upperBound: 1 },
  ];

/**
 * Map a 0-1 score onto a spectrum drawn with equal-width tier segments.
 * Tier thresholds are unevenly spaced, so a linear marker would sit under the
 * wrong label; interpolating inside the matching tier keeps marker and label
 * in agreement. Returns a 0-100 percentage along the track.
 */
export function getTasteSpectrumPosition<Tier extends string>({
  score,
  spectrum,
}: {
  score: number;
  spectrum: readonly TasteSpectrumStop<Tier>[];
}): number {
  if (spectrum.length === 0 || !Number.isFinite(score)) {
    return 0;
  }

  const clamped = Math.max(0, Math.min(1, score));
  const segmentWidth = 100 / spectrum.length;
  let lowerBound = 0;

  for (let index = 0; index < spectrum.length; index++) {
    const upperBound = spectrum[index].upperBound;
    const isLast = index === spectrum.length - 1;
    if (clamped < upperBound || isLast) {
      const span = upperBound - lowerBound;
      const within =
        span > 0 ? Math.max(0, Math.min(1, (clamped - lowerBound) / span)) : 0;
      return (index + within) * segmentWidth;
    }
    lowerBound = upperBound;
  }

  return 100;
}

/**
 * Compute the unbiased weighted mean pairwise cosine distance across distinct
 * watched items in O(1) from linear aggregates:
 *
 *   avgPairCosine = (||sum(w_i * u_i)||^2 - sum(w_i^2)) / ((sum(w_i))^2 - sum(w_i^2))
 *   eclecticism   = 1 - clamp(avgPairCosine, 0, 1)
 *
 * Removing the diagonal i = j prevents users with shorter watch histories from
 * appearing artificially narrower than heavy viewers with the same taste spread.
 */
export function computePairwiseEclecticism({
  sumNormSquared,
  sumWeight,
  sumWeightSquared,
}: {
  sumNormSquared: number;
  sumWeight: number;
  sumWeightSquared: number;
}): number | null {
  if (
    !Number.isFinite(sumNormSquared) ||
    !Number.isFinite(sumWeight) ||
    !Number.isFinite(sumWeightSquared)
  ) {
    return null;
  }

  const denominator = sumWeight * sumWeight - sumWeightSquared;
  if (denominator <= 1e-10) {
    return null;
  }

  const avgPairCosine = (sumNormSquared - sumWeightSquared) / denominator;
  if (!Number.isFinite(avgPairCosine)) {
    return null;
  }

  const clampedCosine = Math.max(0, Math.min(1, avgPairCosine));
  return Math.max(0, Math.min(1, 1 - clampedCosine));
}

export function getEclecticismBadge(
  score: number | null | undefined,
): EclecticismBadge | null {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    return null;
  }

  const clamped = Math.max(0, Math.min(1, score));
  const scorePercent = Math.round(clamped * 100);

  if (clamped < 0.58) {
    return {
      tier: "specialist",
      label: "Specialist",
      scorePercent,
      description:
        "Laser-focused taste — watches stay tightly clustered in a signature lane.",
      badgeClassName:
        "border-purple-500/40 bg-purple-500/15 text-purple-300 hover:bg-purple-500/20",
    };
  }

  if (clamped < 0.72) {
    return {
      tier: "curated",
      label: "Curated",
      scorePercent,
      description: "Selective taste with a clear core and occasional detours.",
      badgeClassName:
        "border-blue-500/40 bg-blue-500/15 text-blue-300 hover:bg-blue-500/20",
    };
  }

  if (clamped < 0.84) {
    return {
      tier: "explorer",
      label: "Explorer",
      scorePercent,
      description:
        "Broad taste spanning multiple distinct moods, eras, and genres.",
      badgeClassName:
        "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/20",
    };
  }

  return {
    tier: "omnivore",
    label: "Omnivore",
    scorePercent,
    description:
      "Wildly eclectic — roams freely across every corner of the library.",
    badgeClassName:
      "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/20",
  };
}

export function computeTasteDriftScore(
  cosineSimilarity: number | null | undefined,
): number | null {
  if (
    typeof cosineSimilarity !== "number" ||
    !Number.isFinite(cosineSimilarity)
  ) {
    return null;
  }

  return Math.max(0, Math.min(1, 1 - cosineSimilarity));
}

export function getTasteDriftBadge(
  driftScore: number | null | undefined,
): TasteDriftBadge | null {
  if (typeof driftScore !== "number" || !Number.isFinite(driftScore)) {
    return null;
  }

  const clamped = Math.max(0, Math.min(1, driftScore));
  const driftPercent = Math.round(clamped * 100);

  if (clamped < 0.18) {
    return {
      tier: "steady",
      label: "Steady Taste",
      driftPercent,
      description:
        "Recent watches stay closely aligned with the all-time taste profile.",
      badgeClassName:
        "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/20",
    };
  }

  if (clamped < 0.36) {
    return {
      tier: "shifting",
      label: "Mild Shift",
      driftPercent,
      description:
        "Exploring slightly new territory compared to the all-time profile.",
      badgeClassName:
        "border-blue-500/40 bg-blue-500/15 text-blue-300 hover:bg-blue-500/20",
    };
  }

  return {
    tier: "new-era",
    label: "New Era",
    driftPercent,
    description:
      "Noticeable taste shift — recent watches are pulling in a fresh direction.",
    badgeClassName:
      "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/20",
  };
}

export function summarizeTopGenres(
  items: Array<{ genres: string[] | null }>,
  limit = 3,
): string[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!item.genres) continue;
    for (const genre of new Set(item.genres)) {
      counts.set(genre, (counts.get(genre) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([genre]) => genre);
}
