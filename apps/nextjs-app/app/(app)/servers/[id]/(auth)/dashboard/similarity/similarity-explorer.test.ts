import { describe, expect, test } from "bun:test";
import {
  detectComfortZonePreset,
  normalizeSimilarityExplorerParams,
} from "./similarity-explorer";

describe("similarity explorer comfort zone params", () => {
  test("defaults to full range with no rating filter", () => {
    const normalized = normalizeSimilarityExplorerParams({});
    expect(normalized.minMatch).toBe(0);
    expect(normalized.maxMatch).toBe(100);
    expect(normalized.minRating).toBeNull();
    expect(detectComfortZonePreset(normalized)).toBe("all");
  });

  test("clamps and orders inverted min/max bounds", () => {
    const normalized = normalizeSimilarityExplorerParams({
      min_match: "85",
      max_match: "40",
      min_rating: "7.5",
    });
    expect(normalized.minMatch).toBe(40);
    expect(normalized.maxMatch).toBe(85);
    expect(normalized.minRating).toBe(7.5);
    expect(detectComfortZonePreset(normalized)).toBe("custom");
  });

  test("ignores invalid bounds and out-of-range ratings", () => {
    const normalized = normalizeSimilarityExplorerParams({
      min_match: "-10",
      max_match: "150",
      min_rating: "99",
    });
    expect(normalized.minMatch).toBe(0);
    expect(normalized.maxMatch).toBe(100);
    expect(normalized.minRating).toBeNull();
  });

  test("recognizes built-in comfort zone presets", () => {
    expect(
      detectComfortZonePreset({ minMatch: 75, maxMatch: 100, minRating: null }),
    ).toBe("safe");
    expect(
      detectComfortZonePreset({ minMatch: 35, maxMatch: 70, minRating: 7 }),
    ).toBe("stretch");
    expect(
      detectComfortZonePreset({ minMatch: 0, maxMatch: 35, minRating: 7 }),
    ).toBe("wildcard");
  });
});
