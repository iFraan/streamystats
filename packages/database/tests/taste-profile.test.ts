import { describe, expect, test } from "bun:test";
import {
  buildTasteProfile,
  type TasteProfileWatchedItem,
} from "../src/taste-profile";

const now = Date.UTC(2026, 10, 14);
const hourTicks = 3600 * 10_000_000;

function movie(
  embedding: number[],
  overrides: Partial<TasteProfileWatchedItem> = {},
): TasteProfileWatchedItem {
  return {
    itemId: crypto.randomUUID(),
    embedding,
    type: "Movie",
    totalPlayDuration: 3600,
    expectedRuntime: hourTicks,
    lastWatchedMs: now,
    episodeCount: 1,
    ...overrides,
  };
}

describe("buildTasteProfile", () => {
  test("needs the minimum number of watched items", () => {
    const watched = [movie([1, 0]), movie([1, 0])];
    expect(buildTasteProfile({ watched, now })).toBeNull();
    expect(buildTasteProfile({ watched, now, minItems: 2 })).not.toBeNull();
    expect(buildTasteProfile({ watched: [], now, minItems: 0 })).toBeNull();
  });

  test("returns a unit-length profile pointing at the watched taste", () => {
    const profile = buildTasteProfile({
      watched: [movie([1, 0]), movie([1, 0]), movie([0, 1])],
      now,
    });
    expect(profile?.itemCount).toBe(3);
    const [x, y] = profile?.embedding ?? [];
    expect(Math.hypot(x, y)).toBeCloseTo(1, 6);
    expect(x).toBeGreaterThan(y);
  });

  test("pushes away from movies the user bounced from", () => {
    const profile = buildTasteProfile({
      watched: [
        movie([1, 0]),
        movie([0, 1], { totalPlayDuration: 60 }),
        movie([1, 0]),
      ],
      now,
    });
    expect(profile?.embedding[1]).toBeLessThan(0);
  });

  test("weights recent watches above old ones", () => {
    const yearAgo = now - 365 * 24 * 60 * 60 * 1000;
    const profile = buildTasteProfile({
      watched: [movie([1, 0]), movie([0, 1], { lastWatchedMs: yearAgo })],
      now,
      minItems: 1,
    });
    const [x, y] = profile?.embedding ?? [];
    expect(x).toBeGreaterThan(y);
    expect(y).toBeGreaterThan(0);
  });

  test("weights series by engaged episodes", () => {
    const series = (episodeCount: number, embedding: number[]) => ({
      ...movie(embedding),
      type: "Series" as const,
      episodeCount,
      expectedRuntime: hourTicks * episodeCount,
      totalPlayDuration: 3600 * episodeCount,
    });
    const profile = buildTasteProfile({
      watched: [series(5, [1, 0]), series(1, [0, 1])],
      now,
      minItems: 1,
    });
    const [x, y] = profile?.embedding ?? [];
    expect(x / y).toBeCloseTo(5, 6);
  });

  test("ignores embeddings with a different dimension", () => {
    const profile = buildTasteProfile({
      watched: [movie([1, 0]), movie([0, 1, 0])],
      now,
      minItems: 1,
    });
    expect(profile?.embedding).toEqual([1, 0]);
  });

  test("returns null when the user only bounced from watched titles", () => {
    const profile = buildTasteProfile({
      watched: [
        movie([1, 0], { totalPlayDuration: 60 }),
        movie([0, 1], { totalPlayDuration: 60 }),
        movie([1, 1], { totalPlayDuration: 60 }),
      ],
      now,
    });
    expect(profile).toBeNull();
  });

  test("decays old bounces so they cannot invert recent positive watches", () => {
    const twoYearsAgo = now - 730 * 24 * 60 * 60 * 1000;
    const profile = buildTasteProfile({
      watched: [
        movie([1, 0]),
        movie([0.9, 0.4], {
          totalPlayDuration: 60,
          lastWatchedMs: twoYearsAgo,
        }),
        movie([0.9, 0.4], {
          totalPlayDuration: 60,
          lastWatchedMs: twoYearsAgo,
        }),
      ],
      now,
    });
    expect(profile).not.toBeNull();
    expect(profile?.embedding[0]).toBeGreaterThan(0.9);
  });

  test("applies logarithmic saturation to extreme rewatches", () => {
    const normal = buildTasteProfile({
      watched: [
        movie([1, 0], { totalPlayDuration: 3600 }),
        movie([0, 1], { totalPlayDuration: 3600 }),
      ],
      now,
      minItems: 1,
    });
    const rewatched = buildTasteProfile({
      watched: [
        movie([1, 0], { totalPlayDuration: 3600 * 10 }),
        movie([0, 1], { totalPlayDuration: 3600 }),
      ],
      now,
      minItems: 1,
    });
    const [rx, ry] = rewatched?.embedding ?? [];
    const [nx, ny] = normal?.embedding ?? [];
    // Rewatch increases weight over a single watch, but saturates well below 10x.
    expect(rx / ry).toBeGreaterThan(nx / ny);
    expect(rx / ry).toBeLessThan(3);
  });

  test("subtracts shared catalog anisotropy when catalogMean is provided", () => {
    // Anisotropic embeddings: all items share a strong [0.8, 0, 0] baseline.
    const catalogMean = [0.8, 0, 0];
    const watched = [
      movie([0.8, 0.6, 0]),
      movie([0.8, 0.5, 0.1]),
      movie([0.8, 0.55, -0.1]),
    ];
    const raw = buildTasteProfile({ watched, now });
    const centered = buildTasteProfile({ watched, now, catalogMean });
    // Debiasing boosts the distinctive taste axis (dim 1) relative to the shared hub axis (dim 0).
    expect(centered?.embedding[1] ?? 0).toBeGreaterThan(raw?.embedding[1] ?? 0);
    expect(centered?.embedding[0] ?? 1).toBeLessThan(raw?.embedding[0] ?? 1);
  });

  test("pushes the profile away from hidden recommendations without changing itemCount", () => {
    const watched = [movie([1, 0, 0]), movie([0.8, 0.6, 0]), movie([1, 0, 0])];
    const base = buildTasteProfile({ watched, now });
    const withHidden = buildTasteProfile({
      watched,
      now,
      hidden: [[0, 1, 0]],
    });
    expect(base).not.toBeNull();
    expect(withHidden).not.toBeNull();
    expect(withHidden?.itemCount).toBe(3);
    expect(withHidden?.embedding[1] ?? 0).toBeLessThan(
      (base?.embedding[1] ?? 0) - 0.15,
    );
  });

  test("bounds hidden recommendation pull so many hides never invert positive taste", () => {
    const watched = [movie([1, 0]), movie([1, 0]), movie([1, 0])];
    const hidden = Array.from({ length: 20 }, () => [1, 0.2]);
    const profile = buildTasteProfile({ watched, now, hidden });
    expect(profile).not.toBeNull();
    // Even hiding 20 items aligned with positive taste keeps positive X alignment.
    expect(profile?.embedding[0] ?? 0).toBeGreaterThan(0.5);
  });

  test("ignores zero and mismatched-dimension hidden embeddings", () => {
    const watched = [movie([1, 0]), movie([1, 0]), movie([1, 0])];
    const base = buildTasteProfile({ watched, now });
    const withInvalidHidden = buildTasteProfile({
      watched,
      now,
      hidden: [
        [0, 0],
        [0, 1, 0],
      ],
    });
    expect(withInvalidHidden?.embedding).toEqual(base?.embedding);
  });
});
