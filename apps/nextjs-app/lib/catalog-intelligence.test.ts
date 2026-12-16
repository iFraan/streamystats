import { describe, expect, test } from "bun:test";
import {
  buildGenreGapSummary,
  classifyAudienceAlignment,
  formatStorageBytes,
  normalizeCatalogIntelligenceType,
} from "./catalog-intelligence";

describe("catalog intelligence helpers", () => {
  test("normalizes item type filter values safely", () => {
    expect(normalizeCatalogIntelligenceType("Movie")).toBe("Movie");
    expect(normalizeCatalogIntelligenceType("Series")).toBe("Series");
    expect(normalizeCatalogIntelligenceType("Episode")).toBe("all");
    expect(normalizeCatalogIntelligenceType(undefined)).toBe("all");
  });

  test("formats byte sizes into human-readable units", () => {
    expect(formatStorageBytes(null)).toBe("—");
    expect(formatStorageBytes(0)).toBe("—");
    expect(formatStorageBytes(500)).toBe("500 B");
    expect(formatStorageBytes(1024 * 1024 * 512)).toBe("512 MB");
    expect(formatStorageBytes(1024 ** 3 * 14.25)).toBe("14.3 GB");
    expect(formatStorageBytes(1024 ** 4 * 1.5)).toBe("1.5 TB");
  });

  test("classifies audience-to-catalog cosine alignment into clear tiers", () => {
    expect(classifyAudienceAlignment(null).label).toBe("Unavailable");
    expect(classifyAudienceAlignment(0.8).label).toBe("Closely Aligned");
    expect(classifyAudienceAlignment(0.55).label).toBe("Moderate Drift");
    expect(classifyAudienceAlignment(0.2).label).toBe("Strong Specialization");
  });

  test("separates craved genres from oversupplied genres cleanly", () => {
    const summary = buildGenreGapSummary({
      craveItemGenres: [
        ["Sci-Fi", "Thriller"],
        ["Sci-Fi", "Mystery"],
        ["Thriller", "Drama"],
      ],
      oversupplyItemGenres: [
        ["Documentary"],
        ["Documentary", "History"],
        ["Western", "Drama"],
      ],
      catalogGenreCounts: new Map([
        ["Sci-Fi", 20],
        ["Documentary", 80],
        ["Drama", 100],
      ]),
      totalCatalogItems: 200,
    });

    expect(summary.cravedGenres[0]?.genre).toBe("Sci-Fi");
    expect(summary.cravedGenres.map((g) => g.genre)).toContain("Thriller");
    expect(summary.oversuppliedGenres[0]?.genre).toBe("Documentary");
    expect(summary.oversuppliedGenres.map((g) => g.genre)).toContain("Western");
    // Drama appeared equally on both sides -> netScore 0 -> omitted from both extremes
    expect(summary.cravedGenres.map((g) => g.genre)).not.toContain("Drama");
    expect(summary.oversuppliedGenres.map((g) => g.genre)).not.toContain(
      "Drama",
    );
  });
});
