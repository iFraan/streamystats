import {
  formatTasteMatchPercent,
  scaleTasteSimilarity,
} from "@/lib/taste-similarity";

export const FOR_YOU_STRONG_THRESHOLD = 0.8;
export const FOR_YOU_GOOD_THRESHOLD = 0.65;

export interface ForYouBadge {
  tier: "strong" | "good";
  percent: number;
  label: string;
  className: string;
}

/**
 * Resolve a "For You" taste match badge for a recently added title using the
 * calibrated display similarity scale. Returns null for low-affinity or
 * unembedded items so cards stay uncluttered.
 */
export function getForYouBadge(
  similarity: number | null | undefined,
): ForYouBadge | null {
  if (typeof similarity !== "number" || !Number.isFinite(similarity)) {
    return null;
  }

  const displaySimilarity = scaleTasteSimilarity(similarity);
  if (displaySimilarity < FOR_YOU_GOOD_THRESHOLD) {
    return null;
  }

  const percent = formatTasteMatchPercent(similarity);
  if (displaySimilarity >= FOR_YOU_STRONG_THRESHOLD) {
    return {
      tier: "strong",
      percent,
      label: `For You · ${percent}%`,
      className: "bg-emerald-600/90 text-white",
    };
  }

  return {
    tier: "good",
    percent,
    label: `${percent}% match`,
    className: "bg-background/90 text-blue-400",
  };
}

export function isForYouMatch(similarity: number | null | undefined): boolean {
  return getForYouBadge(similarity) !== null;
}
