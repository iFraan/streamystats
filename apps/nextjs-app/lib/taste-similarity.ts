const DISPLAY_GAIN = 2.3;
const DISPLAY_EXPONENT = 1.5;
const DISPLAY_KNEE = 0.88;
const DISPLAY_CAP = 0.99;

/**
 * Calibrate a debiased user-taste cosine similarity for display.
 *
 * Subtracting the shared catalog mean removes the ~0.35–0.40 anisotropy floor
 * from OpenAI/text embeddings, compressing top matches into ~0.45–0.60. This
 * strictly monotonic, C1-smooth curve widens separation across that active
 * band and smoothly approaches 99% without hard clipping.
 */
export function scaleTasteSimilarity(similarity: number): number {
  if (!Number.isFinite(similarity) || similarity <= 0) {
    return 0;
  }
  const stretched = DISPLAY_GAIN * similarity ** DISPLAY_EXPONENT;
  if (stretched <= DISPLAY_KNEE) {
    return stretched;
  }
  const headroom = DISPLAY_CAP - DISPLAY_KNEE;
  return (
    DISPLAY_KNEE +
    headroom * (1 - Math.exp(-(stretched - DISPLAY_KNEE) / headroom))
  );
}

/**
 * Exact analytical inverse of `scaleTasteSimilarity`, mapping a calibrated
 * display score in [0, 0.99) back to the raw debiased cosine similarity.
 */
export function invertTasteSimilarity(displaySimilarity: number): number {
  if (!Number.isFinite(displaySimilarity) || displaySimilarity <= 0) {
    return 0;
  }
  if (displaySimilarity >= DISPLAY_CAP) {
    return 1;
  }

  const headroom = DISPLAY_CAP - DISPLAY_KNEE;
  const stretched =
    displaySimilarity <= DISPLAY_KNEE
      ? displaySimilarity
      : DISPLAY_KNEE -
        headroom * Math.log(1 - (displaySimilarity - DISPLAY_KNEE) / headroom);

  return (stretched / DISPLAY_GAIN) ** (1 / DISPLAY_EXPONENT);
}

/**
 * Convert an inclusive displayed match-percentage range (0-100) into raw
 * pgvector cosine distance bounds (`distance = 1 - rawSimilarity`).
 *
 * Uses half-percentage-point edges to match `Math.round` display rounding so
 * every badge rendered inside [minMatch, maxMatch] passes the SQL filter.
 */
export function similarityPercentRangeToDistanceBounds({
  minMatch,
  maxMatch,
}: {
  minMatch: number;
  maxMatch: number;
}): {
  minDistance: number | null;
  maxDistance: number | null;
} {
  const safeMin = Math.max(0, Math.min(100, Math.round(minMatch)));
  const safeMax = Math.max(safeMin, Math.min(100, Math.round(maxMatch)));

  const maxDistance =
    safeMin <= 0
      ? null
      : 1 - invertTasteSimilarity(Math.max(0, (safeMin - 0.5) / 100));

  const minDistance =
    safeMax >= 100
      ? null
      : 1 - invertTasteSimilarity(Math.min(DISPLAY_CAP, (safeMax + 0.5) / 100));

  return { minDistance, maxDistance };
}

export function formatTasteMatchPercent(similarity: number): number {
  return Math.round(scaleTasteSimilarity(similarity) * 100);
}

export function getTasteSimilarityColor(displaySimilarity: number): string {
  if (displaySimilarity >= 0.8) {
    return "text-green-500";
  }
  if (displaySimilarity >= 0.6) {
    return "text-blue-500";
  }
  return "text-yellow-500";
}
