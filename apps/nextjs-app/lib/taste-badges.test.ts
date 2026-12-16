import { describe, expect, test } from "bun:test";
import {
  computePairwiseEclecticism,
  computeTasteDriftScore,
  getEclecticismBadge,
  getTasteDriftBadge,
  summarizeTopGenres,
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
