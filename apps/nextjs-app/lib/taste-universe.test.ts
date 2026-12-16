import { describe, expect, test } from "bun:test";
import {
  buildTasteUniverse,
  makeUserPairKey,
  type TasteUniverseUserInput,
} from "./taste-universe";

function makeUser(
  userId: string,
  userName: string,
  catalogSimilarity: number | null = 0.25,
): TasteUniverseUserInput {
  return {
    userId,
    userName,
    itemCount: 25,
    lastCalculatedAt: new Date("2026-01-01T00:00:00Z"),
    catalogSimilarity,
  };
}

describe("buildTasteUniverse", () => {
  test("returns an empty universe when no users are provided", () => {
    const result = buildTasteUniverse({
      users: [],
      pairScores: new Map(),
    });
    expect(result.nodes).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.center.kind).toBe("centroid");
  });

  test("places similar users close together and opposite tastes far apart", () => {
    const users = [
      makeUser("u1", "Alice", 0.3),
      makeUser("u2", "Bob", 0.32),
      makeUser("u3", "Charlie", 0.1),
      makeUser("u4", "Dana", 0.08),
    ];

    // Two distinct clusters: (u1, u2) and (u3, u4)
    const pairScores = new Map<string, number>([
      [makeUserPairKey("u1", "u2"), 0.92],
      [makeUserPairKey("u3", "u4"), 0.88],
      [makeUserPairKey("u1", "u3"), -0.4],
      [makeUserPairKey("u1", "u4"), -0.35],
      [makeUserPairKey("u2", "u3"), -0.38],
      [makeUserPairKey("u2", "u4"), -0.42],
    ]);

    const universe = buildTasteUniverse({ users, pairScores });
    const byId = new Map(universe.nodes.map((node) => [node.userId, node]));

    const alice = byId.get("u1");
    const bob = byId.get("u2");
    const charlie = byId.get("u3");
    const dana = byId.get("u4");

    expect(alice).toBeDefined();
    expect(bob).toBeDefined();
    expect(charlie).toBeDefined();
    expect(dana).toBeDefined();

    if (!alice || !bob || !charlie || !dana) {
      return;
    }

    const distCluster1 = Math.hypot(alice.x - bob.x, alice.y - bob.y);
    const distCluster2 = Math.hypot(charlie.x - dana.x, charlie.y - dana.y);
    const distBetween = Math.hypot(alice.x - charlie.x, alice.y - charlie.y);

    expect(distCluster1).toBeLessThan(distBetween * 0.4);
    expect(distCluster2).toBeLessThan(distBetween * 0.4);
    expect(alice.nearestNeighbor?.userId).toBe("u2");
    expect(charlie.nearestNeighbor?.userId).toBe("u4");
    expect(universe.center.kind).toBe("catalog");
    expect(universe.varianceExplained).toBeGreaterThan(0.8);
    expect(universe.varianceExplained).toBeLessThanOrEqual(1);
  });

  test("keeps all coordinates bounded within the unit circle and deterministic", () => {
    const users = [
      makeUser("a", "Alex", null),
      makeUser("b", "Blair", null),
      makeUser("c", "Casey", null),
    ];
    const pairScores = new Map<string, number>([
      [makeUserPairKey("a", "b"), 0.5],
      [makeUserPairKey("a", "c"), 0.1],
      [makeUserPairKey("b", "c"), -0.2],
    ]);

    const first = buildTasteUniverse({ users, pairScores });
    const second = buildTasteUniverse({ users, pairScores });

    expect(first.center.kind).toBe("centroid");
    for (const node of first.nodes) {
      expect(Math.hypot(node.x, node.y)).toBeLessThanOrEqual(1.000001);
    }
    expect(first.nodes.map((n) => [n.x, n.y])).toEqual(
      second.nodes.map((n) => [n.x, n.y]),
    );
  });

  test("handles identical user profiles without producing NaN coordinates", () => {
    const users = [makeUser("u1", "One", 0.5), makeUser("u2", "Two", 0.5)];
    const pairScores = new Map<string, number>([
      [makeUserPairKey("u1", "u2"), 1.0],
    ]);

    const result = buildTasteUniverse({ users, pairScores });
    for (const node of result.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
    }
  });
});
