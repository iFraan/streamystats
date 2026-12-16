import { describe, expect, test } from "bun:test";
import {
  COMFORT_ZONES,
  detectComfortZonePreset,
  getComfortZoneForMatch,
  getComfortZonesInRange,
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

describe("comfort zones", () => {
  test("maps a match percentage onto its zone", () => {
    expect(getComfortZoneForMatch(0).id).toBe("wildcard");
    expect(getComfortZoneForMatch(34).id).toBe("wildcard");
    expect(getComfortZoneForMatch(35).id).toBe("stretch");
    expect(getComfortZoneForMatch(74).id).toBe("stretch");
    expect(getComfortZoneForMatch(75).id).toBe("safe");
    expect(getComfortZoneForMatch(100).id).toBe("safe");
    expect(getComfortZoneForMatch(Number.NaN).id).toBe("wildcard");
    expect(getComfortZoneForMatch(140).id).toBe("safe");
  });

  test("lists the zones a range reaches into, ignoring boundary touches", () => {
    const ids = (minMatch: number, maxMatch: number) =>
      getComfortZonesInRange({ minMatch, maxMatch }).map((zone) => zone.id);

    expect(ids(0, 100)).toEqual(["wildcard", "stretch", "safe"]);
    expect(ids(35, 70)).toEqual(["stretch"]);
    expect(ids(0, 35)).toEqual(["wildcard"]);
    expect(ids(75, 100)).toEqual(["safe"]);
    expect(ids(20, 80)).toEqual(["wildcard", "stretch", "safe"]);
    expect(ids(80, 20)).toEqual(["wildcard", "stretch", "safe"]);
    expect(ids(50, 50)).toEqual(["stretch"]);
  });

  test("zones tile the full scale without gaps", () => {
    expect(COMFORT_ZONES[0].minMatch).toBe(0);
    expect(COMFORT_ZONES[COMFORT_ZONES.length - 1].maxMatch).toBe(100);
    for (let i = 1; i < COMFORT_ZONES.length; i++) {
      expect(COMFORT_ZONES[i].minMatch).toBe(COMFORT_ZONES[i - 1].maxMatch);
    }
  });
});
