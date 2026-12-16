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
  accentClassName: string;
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
      className: "bg-black/70 text-white ring-emerald-400/45",
      accentClassName: "text-emerald-300",
    };
  }

  return {
    tier: "good",
    percent,
    label: `${percent}% match`,
    className: "bg-black/60 text-white/85 ring-white/15",
    accentClassName: "text-sky-300",
  };
}

export function isForYouMatch(similarity: number | null | undefined): boolean {
  return getForYouBadge(similarity) !== null;
}
