import { describe, expect, test } from "bun:test";
import {
  computePairwiseEclecticism,
  computeTasteDriftScore,
  ECLECTICISM_SPECTRUM,
  getEclecticismBadge,
  getTasteDriftBadge,
  getTasteSpectrumPosition,
  summarizeTopGenres,
  TASTE_DRIFT_SPECTRUM,
} from "./taste-badges";

describe("computePairwiseEclecticism", () => {
  test("returns 0 for identical unit vectors regardless of sample size", () => {
    // 5 identical unit vectors of weight 1 -> ||sum||^2 = 25, sumW = 5, sumW^2 = 5
    expect(
      computePairwiseEclecticism({
        sumNormSquared: 25,
        sumWeight: 5,
        sumWeightSquared: 5,
      }),
    ).toBeCloseTo(0, 8);

    // 100 identical unit vectors of weight 1 -> ||sum||^2 = 10000
    expect(
      computePairwiseEclecticism({
        sumNormSquared: 10_000,
        sumWeight: 100,
        sumWeightSquared: 100,
      }),
    ).toBeCloseTo(0, 8);
  });

  test("returns 1 for mutually orthogonal unit vectors regardless of sample size", () => {
    // 5 mutually orthogonal unit vectors -> ||sum||^2 = 5, sumW = 5, sumW^2 = 5
    expect(
      computePairwiseEclecticism({
        sumNormSquared: 5,
        sumWeight: 5,
        sumWeightSquared: 5,
      }),
    ).toBeCloseTo(1, 8);
  });

  test("returns null when fewer than two distinct positive-weight items exist", () => {
    expect(
      computePairwiseEclecticism({
        sumNormSquared: 1,
        sumWeight: 1,
        sumWeightSquared: 1,
      }),
    ).toBeNull();
  });
});

describe("taste badge classification", () => {
  test("maps eclecticism scores across Specialist, Curated, Explorer, Omnivore", () => {
    expect(getEclecticismBadge(null)).toBeNull();
    expect(getEclecticismBadge(0.42)?.tier).toBe("specialist");
    expect(getEclecticismBadge(0.65)?.tier).toBe("curated");
    expect(getEclecticismBadge(0.78)?.tier).toBe("explorer");
    expect(getEclecticismBadge(0.91)?.tier).toBe("omnivore");
  });

  test("maps cosine similarity to drift score and badge tiers", () => {
    expect(computeTasteDriftScore(null)).toBeNull();
    expect(computeTasteDriftScore(0.9)).toBeCloseTo(0.1, 6);
    expect(computeTasteDriftScore(-0.2)).toBe(1);

    expect(getTasteDriftBadge(0.1)?.tier).toBe("steady");
    expect(getTasteDriftBadge(0.25)?.tier).toBe("shifting");
    expect(getTasteDriftBadge(0.45)?.tier).toBe("new-era");
  });

  test("summarizes top recurring genres deterministically", () => {
    expect(
      summarizeTopGenres(
        [
          { genres: ["Sci-Fi", "Thriller"] },
          { genres: ["Sci-Fi", "Mystery"] },
          { genres: ["Thriller", "Drama"] },
        ],
        2,
      ),
    ).toEqual(["Sci-Fi", "Thriller"]);
  });
});

describe("getTasteSpectrumPosition", () => {
  test("places tier thresholds on equal-width segment boundaries", () => {
    const at = (score: number) =>
      getTasteSpectrumPosition({ score, spectrum: ECLECTICISM_SPECTRUM });

    expect(at(0)).toBe(0);
    expect(at(0.58)).toBeCloseTo(25, 8);
    expect(at(0.72)).toBeCloseTo(50, 8);
    expect(at(0.84)).toBeCloseTo(75, 8);
    expect(at(1)).toBe(100);
    expect(at(0.29)).toBeCloseTo(12.5, 8);
    expect(at(0.92)).toBeCloseTo(87.5, 8);
  });

  test("keeps the marker inside the segment of the badge tier", () => {
    for (const score of [0.1, 0.57, 0.6, 0.71, 0.8, 0.9]) {
      const badge = getEclecticismBadge(score);
      const index = ECLECTICISM_SPECTRUM.findIndex(
        (stop) => stop.tier === badge?.tier,
      );
      const position = getTasteSpectrumPosition({
        score,
        spectrum: ECLECTICISM_SPECTRUM,
      });
      expect(position).toBeGreaterThanOrEqual(index * 25);
      expect(position).toBeLessThanOrEqual((index + 1) * 25);
    }

    for (const score of [0.05, 0.2, 0.35, 0.7]) {
      const badge = getTasteDriftBadge(score);
      const index = TASTE_DRIFT_SPECTRUM.findIndex(
        (stop) => stop.tier === badge?.tier,
      );
      const position = getTasteSpectrumPosition({
        score,
        spectrum: TASTE_DRIFT_SPECTRUM,
      });
      expect(position).toBeGreaterThanOrEqual((index * 100) / 3);
      expect(position).toBeLessThanOrEqual(((index + 1) * 100) / 3);
    }
  });

  test("clamps out-of-range and non-finite scores", () => {
    const at = (score: number) =>
      getTasteSpectrumPosition({ score, spectrum: TASTE_DRIFT_SPECTRUM });
    expect(at(-1)).toBe(0);
    expect(at(2)).toBe(100);
    expect(at(Number.NaN)).toBe(0);
    expect(getTasteSpectrumPosition({ score: 0.5, spectrum: [] })).toBe(0);
  });
});
