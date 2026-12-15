import { describe, expect, test } from "bun:test";
import {
  formatTasteMatchPercent,
  getTasteSimilarityColor,
  scaleTasteSimilarity,
} from "./taste-similarity";

describe("scaleTasteSimilarity", () => {
  test("returns 0 for non-positive or non-finite values", () => {
    expect(scaleTasteSimilarity(0)).toBe(0);
    expect(scaleTasteSimilarity(-0.25)).toBe(0);
    expect(scaleTasteSimilarity(Number.NaN)).toBe(0);
    expect(scaleTasteSimilarity(Number.POSITIVE_INFINITY)).toBe(0);
  });

  test("is strictly monotonic and stays below 100% even with freshness boost", () => {
    const samples = [0.05, 0.15, 0.25, 0.35, 0.45, 0.48, 0.52, 0.6, 0.75, 1.1];
    const scaled = samples.map(scaleTasteSimilarity);

    for (let i = 1; i < scaled.length; i++) {
      expect(scaled[i]).toBeGreaterThan(scaled[i - 1]);
    }
    expect(scaled[scaled.length - 1]).toBeLessThan(1);
    expect(formatTasteMatchPercent(1.1)).toBe(99);
  });

  test("widens separation across the active debiased recommendation band", () => {
    const rawGap = 0.524 - 0.485;
    const displayGap =
      scaleTasteSimilarity(0.524) - scaleTasteSimilarity(0.485);

    expect(displayGap).toBeGreaterThan(rawGap * 2);
    expect(formatTasteMatchPercent(0.524)).toBeGreaterThanOrEqual(85);
    expect(formatTasteMatchPercent(0.485)).toBeLessThanOrEqual(80);
  });

  test("maps calibrated scores onto the expected badge color tiers", () => {
    expect(getTasteSimilarityColor(scaleTasteSimilarity(0.524))).toBe(
      "text-green-500",
    );
    expect(getTasteSimilarityColor(scaleTasteSimilarity(0.45))).toBe(
      "text-blue-500",
    );
    expect(getTasteSimilarityColor(scaleTasteSimilarity(0.3))).toBe(
      "text-yellow-500",
    );
  });
});
