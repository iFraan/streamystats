import { describe, expect, test } from "bun:test";
import {
  buildTasteUniverse,
  layoutTasteUniverseLabels,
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

describe("layoutTasteUniverseLabels", () => {
  const bounds = { x0: -150, y0: -120, x1: 150, y1: 120 };

  function toRect(
    node: { x: number; y: number; labelWidth: number },
    placement: { dx: number; dy: number; anchor: "start" | "middle" | "end" },
    labelHeight: number,
  ) {
    const anchorX = node.x + placement.dx;
    const x0 =
      placement.anchor === "start"
        ? anchorX
        : placement.anchor === "end"
          ? anchorX - node.labelWidth
          : anchorX - node.labelWidth / 2;
    const centerY = node.y + placement.dy;
    return {
      x0,
      y0: centerY - labelHeight / 2,
      x1: x0 + node.labelWidth,
      y1: centerY + labelHeight / 2,
    };
  }

  test("places an isolated label centered below its node", () => {
    const result = layoutTasteUniverseLabels({
      nodes: [{ id: "a", x: 0, y: 0, radius: 6, labelWidth: 30 }],
      labelHeight: 8,
      gap: 2,
      bounds,
    });
    expect(result.a).toEqual({
      dx: 0,
      dy: 12,
      anchor: "middle",
      visible: true,
    });
  });

  test("keeps labels of neighbouring nodes from overlapping", () => {
    const nodes = [
      { id: "a", x: 0, y: 0, radius: 6, labelWidth: 40 },
      { id: "b", x: 14, y: 2, radius: 6, labelWidth: 40 },
      { id: "c", x: -12, y: 4, radius: 6, labelWidth: 40 },
    ];
    const labelHeight = 8;
    const result = layoutTasteUniverseLabels({
      nodes,
      labelHeight,
      gap: 2,
      bounds,
    });

    const rects = nodes
      .filter((node) => result[node.id]?.visible)
      .map((node) => toRect(node, result[node.id], labelHeight));
    expect(rects.length).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const width =
          Math.min(rects[i].x1, rects[j].x1) -
          Math.max(rects[i].x0, rects[j].x0);
        const height =
          Math.min(rects[i].y1, rects[j].y1) -
          Math.max(rects[i].y0, rects[j].y0);
        const overlap = width > 0 && height > 0 ? width * height : 0;
        expect(overlap).toBeLessThanOrEqual(40 * labelHeight * 0.3);
      }
    }
  });

  test("moves a label away from an obstacle and out-of-bounds slots", () => {
    const result = layoutTasteUniverseLabels({
      nodes: [{ id: "a", x: 0, y: 110, radius: 6, labelWidth: 30 }],
      labelHeight: 8,
      gap: 2,
      bounds,
    });
    expect(result.a.dy).toBeLessThan(0);

    const blocked = layoutTasteUniverseLabels({
      nodes: [{ id: "a", x: 0, y: 0, radius: 6, labelWidth: 30 }],
      labelHeight: 8,
      gap: 2,
      bounds,
      obstacles: [{ x0: -20, y0: 7, x1: 20, y1: 18 }],
    });
    expect(blocked.a).toMatchObject({ dx: 0, dy: -12, visible: true });
  });

  test("hides labels that cannot find a free slot and honours priority", () => {
    const nodes = Array.from({ length: 6 }, (_, index) => ({
      id: `n${index}`,
      x: 0,
      y: 0,
      radius: 6,
      labelWidth: 60,
      priority: index === 5 ? 1 : 0,
    }));
    const result = layoutTasteUniverseLabels({
      nodes,
      labelHeight: 8,
      gap: 2,
      bounds: { x0: -40, y0: -20, x1: 40, y1: 20 },
    });
    expect(result.n5.visible).toBe(true);
    expect(Object.values(result).some((placement) => !placement.visible)).toBe(
      true,
    );
  });
});
