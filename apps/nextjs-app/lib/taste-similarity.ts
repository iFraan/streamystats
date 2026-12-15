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
