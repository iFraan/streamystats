import {
  formatTasteMatchPercent,
  getTasteSimilarityColor,
  scaleTasteSimilarity,
} from "@/lib/taste-similarity";

export interface TasteSimilarityBadge {
  label: string;
  className: string;
}

export function getTasteSimilarityBadge(
  similarity: number | null,
): TasteSimilarityBadge | null {
  if (similarity === null) {
    return null;
  }

  const displaySimilarity = scaleTasteSimilarity(similarity);
  return {
    label: `${formatTasteMatchPercent(similarity)}% vs user taste`,
    className: getTasteSimilarityColor(displaySimilarity),
  };
}
