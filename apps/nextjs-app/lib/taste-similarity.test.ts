import { describe, expect, test } from "bun:test";
import {
  formatTasteMatchPercent,
  getTasteSimilarityColor,
  invertTasteSimilarity,
  scaleTasteSimilarity,
  similarityPercentRangeToDistanceBounds,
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

describe("invertTasteSimilarity", () => {
  test("inverts scaleTasteSimilarity across linear and knee regions", () => {
    const samples = [0.05, 0.2, 0.35, 0.48, 0.52, 0.6, 0.72];
    for (const raw of samples) {
      const display = scaleTasteSimilarity(raw);
      expect(invertTasteSimilarity(display)).toBeCloseTo(raw, 6);
    }
  });

  test("returns boundary values for out-of-range inputs", () => {
    expect(invertTasteSimilarity(-0.1)).toBe(0);
    expect(invertTasteSimilarity(0)).toBe(0);
    expect(invertTasteSimilarity(0.99)).toBe(1);
    expect(invertTasteSimilarity(1.2)).toBe(1);
  });

  test("converts percentage windows into exact cosine distance bounds", () => {
    expect(
      similarityPercentRangeToDistanceBounds({ minMatch: 0, maxMatch: 100 }),
    ).toEqual({ minDistance: null, maxDistance: null });

    const stretch = similarityPercentRangeToDistanceBounds({
      minMatch: 35,
      maxMatch: 70,
    });
    expect(stretch.minDistance).not.toBeNull();
    expect(stretch.maxDistance).not.toBeNull();
    if (stretch.minDistance !== null && stretch.maxDistance !== null) {
      expect(stretch.minDistance).toBeLessThan(stretch.maxDistance);
      const rawAtMin = 1 - stretch.maxDistance;
      const rawAtMax = 1 - stretch.minDistance;
      expect(formatTasteMatchPercent(rawAtMin + 1e-4)).toBe(35);
      expect(formatTasteMatchPercent(rawAtMax - 1e-4)).toBe(70);
    }
  });
});
