import { describe, expect, test } from "bun:test";
import { getForYouBadge, isForYouMatch } from "./for-you-badge";

describe("getForYouBadge", () => {
  test("returns null for null, undefined, non-finite, or low similarity values", () => {
    expect(getForYouBadge(null)).toBeNull();
    expect(getForYouBadge(undefined)).toBeNull();
    expect(getForYouBadge(Number.NaN)).toBeNull();
    expect(getForYouBadge(0.1)).toBeNull();
    expect(getForYouBadge(0.35)).toBeNull();
    expect(isForYouMatch(0.35)).toBe(false);
  });

  test("returns a good match badge for calibrated 65%-79% matches", () => {
    // 0.45 raw -> 2.3 * 0.45^1.5 ~= 0.694 (69%)
    const badge = getForYouBadge(0.45);
    expect(badge).not.toBeNull();
    expect(badge?.tier).toBe("good");
    expect(badge?.percent).toBeGreaterThanOrEqual(65);
    expect(badge?.percent).toBeLessThan(80);
    expect(badge?.label).toBe(`${badge?.percent}% match`);
    expect(isForYouMatch(0.45)).toBe(true);
  });

  test("returns a strong For You badge for calibrated 80%+ matches", () => {
    // 0.52 raw -> 2.3 * 0.52^1.5 ~= 0.862 (86%)
    const badge = getForYouBadge(0.52);
    expect(badge).not.toBeNull();
    expect(badge?.tier).toBe("strong");
    expect(badge?.percent).toBeGreaterThanOrEqual(80);
    expect(badge?.label).toBe(`For You · ${badge?.percent}%`);
    expect(isForYouMatch(0.52)).toBe(true);
  });
});
