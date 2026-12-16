export interface TasteUniverseUserInput {
  userId: string;
  userName: string;
  itemCount: number;
  lastCalculatedAt: Date;
  catalogSimilarity: number | null;
}

export interface TasteUniverseNeighbor {
  userId: string;
  userName: string;
  similarity: number;
}

export interface TasteUniverseNode {
  userId: string;
  userName: string;
  itemCount: number;
  lastCalculatedAt: string;
  x: number;
  y: number;
  hue: number;
  catalogSimilarity: number | null;
  distanceFromCenter: number;
  nearestNeighbor: TasteUniverseNeighbor | null;
  farthestNeighbor: TasteUniverseNeighbor | null;
}

export interface TasteUniverseEdge {
  leftUserId: string;
  rightUserId: string;
  similarity: number;
  isNearestNeighbor: boolean;
}

export interface TasteUniverseCenter {
  x: number;
  y: number;
  kind: "catalog" | "centroid";
  label: string;
}

export interface TasteUniverseData {
  nodes: TasteUniverseNode[];
  edges: TasteUniverseEdge[];
  center: TasteUniverseCenter;
  varianceExplained: number;
  pairSimilarities: Record<string, number>;
}

const STRONG_EDGE_SIMILARITY = 0.45;
const MAX_EXTRA_EDGES = 18;
const JACOBI_MAX_SWEEPS = 50;
const JACOBI_EPSILON = 1e-12;

export function makeUserPairKey(
  leftUserId: string,
  rightUserId: string,
): string {
  return leftUserId < rightUserId
    ? `${leftUserId}\0${rightUserId}`
    : `${rightUserId}\0${leftUserId}`;
}

function clampCosine(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function squaredChordDistance(cosineSimilarity: number): number {
  return Math.max(0, 2 * (1 - clampCosine(cosineSimilarity)));
}

/**
 * Compute eigenvalues and unit eigenvectors of a small real symmetric matrix
 * using the cyclic Jacobi method. Guarantees orthogonal eigenvectors even when
 * eigenvalues are repeated or near zero.
 */
function jacobiEigenDecomposition(matrix: number[][]): {
  eigenvalues: number[];
  eigenvectors: number[][];
} {
  const n = matrix.length;
  const a = matrix.map((row) => [...row]);
  const v: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );

  for (let sweep = 0; sweep < JACOBI_MAX_SWEEPS; sweep++) {
    let maxOffDiag = 0;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const val = Math.abs(a[p][q]);
        if (val > maxOffDiag) {
          maxOffDiag = val;
        }
      }
    }
    if (maxOffDiag < JACOBI_EPSILON) {
      break;
    }

    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p][q];
        if (Math.abs(apq) < JACOBI_EPSILON) {
          continue;
        }

        const app = a[p][p];
        const aqq = a[q][q];
        const tau = (aqq - app) / (2 * apq);
        const t =
          tau >= 0
            ? 1 / (tau + Math.sqrt(1 + tau * tau))
            : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        a[p][p] = app - t * apq;
        a[q][q] = aqq + t * apq;
        a[p][q] = 0;
        a[q][p] = 0;

        for (let k = 0; k < n; k++) {
          if (k === p || k === q) continue;
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[p][k] = a[k][p];
          a[k][q] = s * akp + c * akq;
          a[q][k] = a[k][q];
        }

        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }

  const eigenvalues = Array.from({ length: n }, (_, i) => a[i][i]);
  return { eigenvalues, eigenvectors: v };
}

function stabilizeAxisSign(values: number[], userCount: number): number[] {
  for (let i = 0; i < userCount; i++) {
    if (Math.abs(values[i]) > 1e-6) {
      return values[i] < 0 ? values.map((val) => -val) : values;
    }
  }
  return values;
}

function computeHueFromCoords(
  x: number,
  y: number,
  fallbackIndex: number,
): number {
  const radius = Math.hypot(x, y);
  if (radius < 1e-4) {
    return (210 + fallbackIndex * 47) % 360;
  }
  const degrees = (Math.atan2(y, x) * 180) / Math.PI;
  return ((degrees % 360) + 360) % 360;
}

/**
 * Project users (and optionally the server catalog centroid) into a 2D map
 * via Classical MDS on unit-hypersphere chord distances.
 */
export function buildTasteUniverse({
  users,
  pairScores,
}: {
  users: TasteUniverseUserInput[];
  pairScores: ReadonlyMap<string, number>;
}): TasteUniverseData {
  if (users.length === 0) {
    return {
      nodes: [],
      edges: [],
      center: { x: 0, y: 0, kind: "centroid", label: "Average User Taste" },
      varianceExplained: 1,
      pairSimilarities: {},
    };
  }

  const n = users.length;
  const includeCatalogCenter =
    n >= 2 &&
    users.every(
      (user) =>
        typeof user.catalogSimilarity === "number" &&
        Number.isFinite(user.catalogSimilarity),
    );
  const m = includeCatalogCenter ? n + 1 : n;

  // Build symmetric squared chord distance matrix D^2.
  const d2: number[][] = Array.from({ length: m }, () =>
    new Array<number>(m).fill(0),
  );

  const pairSimilarities: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const key = makeUserPairKey(users[i].userId, users[j].userId);
      const rawSim = pairScores.get(key);
      const sim = typeof rawSim === "number" ? clampCosine(rawSim) : 0;
      pairSimilarities[key] = sim;
      const distSq = squaredChordDistance(sim);
      d2[i][j] = distSq;
      d2[j][i] = distSq;
    }
  }

  if (includeCatalogCenter) {
    const centerIdx = n;
    for (let i = 0; i < n; i++) {
      const sim = clampCosine(users[i].catalogSimilarity ?? 0);
      const distSq = squaredChordDistance(sim);
      d2[i][centerIdx] = distSq;
      d2[centerIdx][i] = distSq;
    }
  }

  // Double-center D^2 into Gram matrix B = -0.5 * J * D^2 * J.
  const rowMeans = d2.map((row) => row.reduce((sum, val) => sum + val, 0) / m);
  const grandMean = rowMeans.reduce((sum, val) => sum + val, 0) / m;
  const b: number[][] = Array.from({ length: m }, (_, i) =>
    Array.from(
      { length: m },
      (_, j) => -0.5 * (d2[i][j] - rowMeans[i] - rowMeans[j] + grandMean),
    ),
  );

  const { eigenvalues, eigenvectors } = jacobiEigenDecomposition(b);
  const rankedIndices = eigenvalues
    .map((value, index) => ({ value, index }))
    .sort((left, right) => right.value - left.value);

  const first = rankedIndices[0];
  const second = rankedIndices[1];
  const lambda1 = first && first.value > 0 ? first.value : 0;
  const lambda2 = second && second.value > 0 ? second.value : 0;
  const totalPositiveVariance = rankedIndices.reduce(
    (sum, entry) => sum + Math.max(entry.value, 0),
    0,
  );
  const varianceExplained =
    totalPositiveVariance > 1e-12
      ? Math.min(1, (lambda1 + lambda2) / totalPositiveVariance)
      : 1;

  const scale1 = Math.sqrt(lambda1);
  const scale2 = Math.sqrt(lambda2);

  let rawX = Array.from({ length: m }, (_, i) =>
    first ? eigenvectors[i][first.index] * scale1 : 0,
  );
  let rawY = Array.from({ length: m }, (_, i) =>
    second ? eigenvectors[i][second.index] * scale2 : 0,
  );

  rawX = stabilizeAxisSign(rawX, n);
  rawY = stabilizeAxisSign(rawY, n);

  // Recenter around the user centroid so users fill the canvas symmetrically.
  let userMeanX = 0;
  let userMeanY = 0;
  for (let i = 0; i < n; i++) {
    userMeanX += rawX[i];
    userMeanY += rawY[i];
  }
  userMeanX /= n;
  userMeanY /= n;

  const shiftedX = rawX.map((val) => val - userMeanX);
  const shiftedY = rawY.map((val) => val - userMeanY);

  let maxExtent = 0;
  for (let i = 0; i < m; i++) {
    const r = Math.hypot(shiftedX[i], shiftedY[i]);
    if (r > maxExtent) maxExtent = r;
  }
  const norm = maxExtent > 1e-9 ? maxExtent : 1;

  const normX = shiftedX.map((val) => val / norm);
  const normY = shiftedY.map((val) => val / norm);

  const center: TasteUniverseCenter = includeCatalogCenter
    ? {
        x: normX[n],
        y: normY[n],
        kind: "catalog",
        label: "Catalog Center",
      }
    : {
        x: 0,
        y: 0,
        kind: "centroid",
        label: "Average User Taste",
      };

  const nearestByUser = new Map<string, TasteUniverseNeighbor>();
  const farthestByUser = new Map<string, TasteUniverseNeighbor>();
  const edgeMap = new Map<string, TasteUniverseEdge>();

  for (let i = 0; i < n; i++) {
    const user = users[i];
    let nearest: TasteUniverseNeighbor | null = null;
    let farthest: TasteUniverseNeighbor | null = null;

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const other = users[j];
      const key = makeUserPairKey(user.userId, other.userId);
      const similarity = pairSimilarities[key] ?? 0;

      if (!nearest || similarity > nearest.similarity) {
        nearest = {
          userId: other.userId,
          userName: other.userName,
          similarity,
        };
      }
      if (!farthest || similarity < farthest.similarity) {
        farthest = {
          userId: other.userId,
          userName: other.userName,
          similarity,
        };
      }
    }

    if (nearest) {
      nearestByUser.set(user.userId, nearest);
      if (nearest.similarity > 0) {
        const key = makeUserPairKey(user.userId, nearest.userId);
        const [leftUserId, rightUserId] =
          user.userId < nearest.userId
            ? [user.userId, nearest.userId]
            : [nearest.userId, user.userId];
        edgeMap.set(key, {
          leftUserId,
          rightUserId,
          similarity: nearest.similarity,
          isNearestNeighbor: true,
        });
      }
    }
    if (farthest) {
      farthestByUser.set(user.userId, farthest);
    }
  }

  // Add strong secondary connections so clusters become visibly linked without
  // turning large servers into a hairball.
  const strongCandidateEdges: TasteUniverseEdge[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const key = makeUserPairKey(users[i].userId, users[j].userId);
      if (edgeMap.has(key)) continue;
      const similarity = pairSimilarities[key] ?? 0;
      if (similarity >= STRONG_EDGE_SIMILARITY) {
        strongCandidateEdges.push({
          leftUserId: users[i].userId,
          rightUserId: users[j].userId,
          similarity,
          isNearestNeighbor: false,
        });
      }
    }
  }
  strongCandidateEdges.sort((a, b) => b.similarity - a.similarity);
  for (const edge of strongCandidateEdges.slice(0, MAX_EXTRA_EDGES)) {
    edgeMap.set(makeUserPairKey(edge.leftUserId, edge.rightUserId), edge);
  }

  const nodes: TasteUniverseNode[] = users.map((user, index) => {
    const x = normX[index];
    const y = normY[index];
    return {
      userId: user.userId,
      userName: user.userName,
      itemCount: user.itemCount,
      lastCalculatedAt: user.lastCalculatedAt.toISOString(),
      x,
      y,
      hue: computeHueFromCoords(x - center.x, y - center.y, index),
      catalogSimilarity: user.catalogSimilarity,
      distanceFromCenter: Math.hypot(x - center.x, y - center.y),
      nearestNeighbor: nearestByUser.get(user.userId) ?? null,
      farthestNeighbor: farthestByUser.get(user.userId) ?? null,
    };
  });

  const edges = [...edgeMap.values()].sort(
    (a, b) => b.similarity - a.similarity,
  );

  return {
    nodes,
    edges,
    center,
    varianceExplained,
    pairSimilarities,
  };
}

export interface TasteUniverseLabelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface TasteUniverseLabelInput {
  id: string;
  x: number;
  y: number;
  radius: number;
  labelWidth: number;
  priority?: number;
}

export interface TasteUniverseLabelPlacement {
  dx: number;
  dy: number;
  anchor: "start" | "middle" | "end";
  visible: boolean;
}

const LABEL_MAX_OVERLAP_RATIO = 0.3;
const LABEL_OUT_OF_BOUNDS_WEIGHT = 4;

function rectOverlapArea(
  a: TasteUniverseLabelRect,
  b: TasteUniverseLabelRect,
): number {
  const width = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const height = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return width > 0 && height > 0 ? width * height : 0;
}

function rectArea(rect: TasteUniverseLabelRect): number {
  return Math.max(0, rect.x1 - rect.x0) * Math.max(0, rect.y1 - rect.y0);
}

/**
 * Greedy label placement for the taste map. Each label tries eight slots
 * around its node (below first, since that is where readers expect it) and
 * takes the one overlapping the least with other nodes, already placed labels
 * and caller-supplied obstacles. Labels that cannot find a mostly free slot are
 * flagged invisible so tight clusters stay legible instead of smearing names
 * on top of each other.
 */
export function layoutTasteUniverseLabels({
  nodes,
  labelHeight,
  gap,
  bounds,
  obstacles = [],
}: {
  nodes: TasteUniverseLabelInput[];
  labelHeight: number;
  gap: number;
  bounds: TasteUniverseLabelRect;
  obstacles?: TasteUniverseLabelRect[];
}): Record<string, TasteUniverseLabelPlacement> {
  const nodeRects = nodes.map((node) => ({
    id: node.id,
    rect: {
      x0: node.x - node.radius,
      y0: node.y - node.radius,
      x1: node.x + node.radius,
      y1: node.y + node.radius,
    },
  }));

  const ordered = nodes
    .map((node, index) => ({ node, index }))
    .sort(
      (a, b) =>
        (b.node.priority ?? 0) - (a.node.priority ?? 0) || a.index - b.index,
    );

  const placedRects: TasteUniverseLabelRect[] = [];
  const placements: Record<string, TasteUniverseLabelPlacement> = {};
  const boundsArea = rectArea(bounds);

  for (const { node } of ordered) {
    const halfHeight = labelHeight / 2;
    const vertical = node.radius + gap + halfHeight;
    const horizontal = node.radius + gap;
    const diagonal = node.radius * 0.7 + gap;
    const candidates: Array<Omit<TasteUniverseLabelPlacement, "visible">> = [
      { dx: 0, dy: vertical, anchor: "middle" },
      { dx: 0, dy: -vertical, anchor: "middle" },
      { dx: horizontal, dy: 0, anchor: "start" },
      { dx: -horizontal, dy: 0, anchor: "end" },
      { dx: diagonal, dy: diagonal + halfHeight, anchor: "start" },
      { dx: -diagonal, dy: diagonal + halfHeight, anchor: "end" },
      { dx: diagonal, dy: -(diagonal + halfHeight), anchor: "start" },
      { dx: -diagonal, dy: -(diagonal + halfHeight), anchor: "end" },
    ];

    let best: {
      candidate: Omit<TasteUniverseLabelPlacement, "visible">;
      rect: TasteUniverseLabelRect;
      cost: number;
    } | null = null;

    for (const candidate of candidates) {
      const anchorX = node.x + candidate.dx;
      const centerY = node.y + candidate.dy;
      const x0 =
        candidate.anchor === "start"
          ? anchorX
          : candidate.anchor === "end"
            ? anchorX - node.labelWidth
            : anchorX - node.labelWidth / 2;
      const rect: TasteUniverseLabelRect = {
        x0,
        y0: centerY - halfHeight,
        x1: x0 + node.labelWidth,
        y1: centerY + halfHeight,
      };

      let cost = 0;
      for (const other of nodeRects) {
        if (other.id === node.id) continue;
        cost += rectOverlapArea(rect, other.rect);
      }
      for (const placed of placedRects) {
        cost += rectOverlapArea(rect, placed);
      }
      for (const obstacle of obstacles) {
        cost += rectOverlapArea(rect, obstacle);
      }
      if (boundsArea > 0) {
        const outside = rectArea(rect) - rectOverlapArea(rect, bounds);
        cost += outside * LABEL_OUT_OF_BOUNDS_WEIGHT;
      }

      if (!best || cost < best.cost - 1e-9) {
        best = { candidate, rect, cost };
      }
      if (cost <= 1e-9) break;
    }

    if (!best) continue;

    const area = rectArea(best.rect);
    const visible = area <= 0 || best.cost / area <= LABEL_MAX_OVERLAP_RATIO;
    if (visible) {
      placedRects.push(best.rect);
    }
    placements[node.id] = { ...best.candidate, visible };
  }

  return placements;
}
