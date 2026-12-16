"use client";

import {
  Compass,
  Eye,
  GitCompareArrows,
  MousePointerClick,
  Orbit,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  type ReactNode,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";
import { Poster } from "@/app/(app)/servers/[id]/(auth)/dashboard/Poster";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  getTasteUniverseRegionItems,
  type TasteUniverseRegionItem,
} from "@/lib/db/taste-universe";
import {
  formatTasteMatchPercent,
  getTasteSimilarityColor,
  scaleTasteSimilarity,
} from "@/lib/taste-similarity";
import {
  layoutTasteUniverseLabels,
  makeUserPairKey,
  type TasteUniverseData,
  type TasteUniverseLabelRect,
  type TasteUniverseNode,
} from "@/lib/taste-universe";
import type { ServerPublic } from "@/lib/types";
import { cn } from "@/lib/utils";

interface TasteUniverseMapProps {
  server: ServerPublic;
  universe: TasteUniverseData;
}

const PLOT_RADIUS = 100;
const VIEW = { x: -155, y: -125, width: 310, height: 250 };
const LABEL_FONT_SIZE = 6.2;
const LABEL_HEIGHT = 8;
const LABEL_CHAR_WIDTH = LABEL_FONT_SIZE * 0.56;
const LABEL_MAX_CHARS = 14;
const LABEL_BOUNDS: TasteUniverseLabelRect = {
  x0: VIEW.x + 3,
  y0: VIEW.y + 3,
  x1: VIEW.x + VIEW.width - 3,
  y1: VIEW.y + VIEW.height - 3,
};
const SELECTION_LETTERS = ["A", "B"];
const LABEL_STROKE = {
  paintOrder: "stroke",
  stroke: "#09090b",
  strokeWidth: 2.6,
  strokeLinejoin: "round",
} as const;

// Fixed seed so the backdrop is identical on server and client renders.
const BACKDROP_STARS = (() => {
  let seed = 20240917;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  return Array.from({ length: 64 }, (_, index) => ({
    id: index,
    x: VIEW.x + next() * VIEW.width,
    y: VIEW.y + next() * VIEW.height,
    r: 0.25 + next() * 0.45,
    opacity: 0.08 + next() * 0.22,
  }));
})();

function formatRawPercent(similarity: number): string {
  return `${Math.round(Math.max(0, Math.min(1, similarity)) * 100)}%`;
}

function getNodeRadius(itemCount: number, maxItems: number): number {
  if (maxItems <= 1) return 7;
  const ratio = Math.log1p(Math.max(0, itemCount)) / Math.log1p(maxItems);
  return 5.5 + ratio * 4;
}

function toPlotCoord(value: number): number {
  return value * PLOT_RADIUS;
}

function nodeColor(hue: number, alpha = 1): string {
  return `hsla(${Math.round(hue)}, 72%, 62%, ${alpha})`;
}

function truncateLabel(name: string): string {
  return name.length > LABEL_MAX_CHARS
    ? `${name.slice(0, LABEL_MAX_CHARS - 1)}…`
    : name;
}

function getInitials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase();
}

function describePair(similarity: number): string {
  if (similarity >= 0.6) return "Taste twins";
  if (similarity >= 0.45) return "Kindred spirits";
  if (similarity >= 0.25) return "Some common ground";
  if (similarity >= 0.1) return "Mostly different lanes";
  return "Worlds apart";
}

function UserChip({
  node,
  letter,
}: {
  node: TasteUniverseNode;
  letter?: string;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-zinc-950 ring-2 ring-white/15"
        style={{ backgroundColor: nodeColor(node.hue) }}
      >
        {letter ?? getInitials(node.userName)}
      </span>
      <span className="truncate text-sm font-semibold">{node.userName}</span>
    </span>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-white/10 bg-background/60 px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 truncate text-sm font-semibold tabular-nums">
        {value}
      </p>
    </div>
  );
}

function ShortcutButton({
  caption,
  title,
  trailing,
  onClick,
}: {
  caption: string;
  title: string;
  trailing: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between gap-2 rounded-md border border-white/10 bg-background/60 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="min-w-0">
        <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
          {caption}
        </span>
        <span className="block truncate text-sm font-medium">{title}</span>
      </span>
      <span className="shrink-0">{trailing}</span>
    </button>
  );
}

export function TasteUniverseMap({ server, universe }: TasteUniverseMapProps) {
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [hoveredUserId, setHoveredUserId] = useState<string | null>(null);
  const [showEdges, setShowEdges] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [unwatchedOnly, setUnwatchedOnly] = useState(true);
  const [regionItems, setRegionItems] = useState<TasteUniverseRegionItem[]>([]);
  const [isPending, startTransition] = useTransition();

  const nodeById = useMemo(
    () => new Map(universe.nodes.map((node) => [node.userId, node])),
    [universe.nodes],
  );

  const maxItems = useMemo(
    () =>
      universe.nodes.reduce((max, node) => Math.max(max, node.itemCount), 1),
    [universe.nodes],
  );

  const selectedNodes = useMemo(
    () =>
      selectedUserIds
        .map((id) => nodeById.get(id))
        .filter((node): node is TasteUniverseNode => node !== undefined),
    [nodeById, selectedUserIds],
  );

  const primaryNode = selectedNodes[0] ?? null;
  const secondaryNode = selectedNodes[1] ?? null;
  const activeFocusId = hoveredUserId ?? primaryNode?.userId ?? null;

  const centerRanking = useMemo(
    () =>
      [...universe.nodes].sort(
        (a, b) => a.distanceFromCenter - b.distanceFromCenter,
      ),
    [universe.nodes],
  );
  const mostMainstream = centerRanking[0] ?? null;
  const mostNiche = centerRanking[centerRanking.length - 1] ?? null;
  const tightestEdge = universe.edges[0] ?? null;
  const tightestLeft = tightestEdge
    ? (nodeById.get(tightestEdge.leftUserId) ?? null)
    : null;
  const tightestRight = tightestEdge
    ? (nodeById.get(tightestEdge.rightUserId) ?? null)
    : null;

  const bridgeSimilarity = useMemo(() => {
    if (!primaryNode || !secondaryNode) return null;
    const key = makeUserPairKey(primaryNode.userId, secondaryNode.userId);
    return universe.pairSimilarities[key] ?? null;
  }, [primaryNode, secondaryNode, universe.pairSimilarities]);

  const focusNeighborhood = useMemo(() => {
    if (activeFocusId === null) return null;
    const related = new Set<string>([activeFocusId, ...selectedUserIds]);
    for (const edge of universe.edges) {
      if (edge.leftUserId === activeFocusId) related.add(edge.rightUserId);
      if (edge.rightUserId === activeFocusId) related.add(edge.leftUserId);
    }
    return related;
  }, [activeFocusId, selectedUserIds, universe.edges]);

  const centerX = toPlotCoord(universe.center.x);
  const centerY = toPlotCoord(universe.center.y);

  const midpoint = useMemo(() => {
    if (!primaryNode || !secondaryNode) return null;
    const x = (toPlotCoord(primaryNode.x) + toPlotCoord(secondaryNode.x)) / 2;
    const y = (toPlotCoord(primaryNode.y) + toPlotCoord(secondaryNode.y)) / 2;
    const text =
      bridgeSimilarity !== null
        ? `${formatRawPercent(bridgeSimilarity)} alike`
        : "Midpoint";
    const width = text.length * 3.3 + 8;
    const pillY = y < VIEW.y + 30 ? y + 13 : y - 13;
    return { x, y, text, width, pillY };
  }, [primaryNode, secondaryNode, bridgeSimilarity]);

  const labelPlacements = useMemo(() => {
    const obstacles: TasteUniverseLabelRect[] = [
      { x0: centerX - 5, y0: centerY - 6, x1: centerX + 5, y1: centerY + 6 },
    ];
    if (showLabels) {
      const centerLabelHalf = (universe.center.label.length * 3.1) / 2;
      obstacles.push({
        x0: centerX - centerLabelHalf,
        y0: centerY + 7,
        x1: centerX + centerLabelHalf,
        y1: centerY + 14,
      });
    }
    if (midpoint) {
      obstacles.push(
        {
          x0: midpoint.x - 6,
          y0: midpoint.y - 6,
          x1: midpoint.x + 6,
          y1: midpoint.y + 6,
        },
        {
          x0: midpoint.x - midpoint.width / 2,
          y0: midpoint.pillY - 5,
          x1: midpoint.x + midpoint.width / 2,
          y1: midpoint.pillY + 5,
        },
      );
    }

    return layoutTasteUniverseLabels({
      nodes: universe.nodes.map((node) => ({
        id: node.userId,
        x: toPlotCoord(node.x),
        y: toPlotCoord(node.y),
        radius: getNodeRadius(node.itemCount, maxItems) + 1.5,
        labelWidth: truncateLabel(node.userName).length * LABEL_CHAR_WIDTH,
        priority: selectedUserIds.includes(node.userId) ? 1 : 0,
      })),
      labelHeight: LABEL_HEIGHT,
      gap: 2,
      bounds: LABEL_BOUNDS,
      obstacles,
    });
  }, [
    centerX,
    centerY,
    maxItems,
    midpoint,
    selectedUserIds,
    showLabels,
    universe.center.label,
    universe.nodes,
  ]);

  useEffect(() => {
    if (selectedUserIds.length === 0) {
      setRegionItems([]);
      return;
    }

    let cancelled = false;
    startTransition(() => {
      void getTasteUniverseRegionItems({
        serverId: server.id,
        userIds: selectedUserIds,
        unwatchedOnly,
        limit: 6,
      })
        .then((items) => {
          if (!cancelled) {
            setRegionItems(items);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setRegionItems([]);
          }
        });
    });

    return () => {
      cancelled = true;
    };
  }, [selectedUserIds, server.id, unwatchedOnly]);

  const handleNodeClick = (userId: string) => {
    setSelectedUserIds((prev) => {
      if (prev.includes(userId)) {
        return prev.filter((id) => id !== userId);
      }
      if (prev.length === 0) {
        return [userId];
      }
      return [prev[0], userId];
    });
  };

  const variancePct = Math.round(universe.varianceExplained * 100);
  const primaryRank = primaryNode
    ? centerRanking.findIndex((node) => node.userId === primaryNode.userId) + 1
    : 0;

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-blue-400" />
            2D Taste Universe
          </CardTitle>
          <CardDescription className="max-w-2xl">
            Users projected from high-dimensional taste embeddings. Closer dots
            share stronger taste; pick two users to explore their midpoint.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Badge
            variant="outline"
            className="border-white/10 font-mono text-[11px] font-normal text-muted-foreground"
            title="Share of the taste variance this 2D projection preserves"
          >
            {variancePct}% variance shown
          </Badge>
          <div className="flex items-center gap-1.5">
            <Switch
              id="universe-edges"
              checked={showEdges}
              onCheckedChange={setShowEdges}
            />
            <Label htmlFor="universe-edges" className="cursor-pointer text-xs">
              Links
            </Label>
          </div>
          <div className="flex items-center gap-1.5">
            <Switch
              id="universe-labels"
              checked={showLabels}
              onCheckedChange={setShowLabels}
            />
            <Label htmlFor="universe-labels" className="cursor-pointer text-xs">
              Labels
            </Label>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="relative overflow-hidden rounded-lg border border-white/10 bg-zinc-950">
            <svg
              viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`}
              className="h-[380px] w-full select-none sm:h-[460px]"
              role="img"
              aria-label="2D Taste Universe map of user taste profiles"
            >
              <defs>
                <radialGradient id="universe-bg" cx="50%" cy="50%" r="65%">
                  <stop offset="0%" stopColor="rgba(59, 130, 246, 0.16)" />
                  <stop offset="50%" stopColor="rgba(168, 85, 247, 0.06)" />
                  <stop offset="100%" stopColor="rgba(9, 9, 11, 0)" />
                </radialGradient>
                <filter
                  id="node-glow"
                  x="-80%"
                  y="-80%"
                  width="260%"
                  height="260%"
                >
                  <feGaussianBlur stdDeviation="2.8" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                {primaryNode && secondaryNode && (
                  <linearGradient
                    id="bridge-gradient"
                    gradientUnits="userSpaceOnUse"
                    x1={toPlotCoord(primaryNode.x)}
                    y1={toPlotCoord(primaryNode.y)}
                    x2={toPlotCoord(secondaryNode.x)}
                    y2={toPlotCoord(secondaryNode.y)}
                  >
                    <stop offset="0%" stopColor={nodeColor(primaryNode.hue)} />
                    <stop offset="50%" stopColor="#fde68a" />
                    <stop
                      offset="100%"
                      stopColor={nodeColor(secondaryNode.hue)}
                    />
                  </linearGradient>
                )}
              </defs>

              <rect
                x={VIEW.x}
                y={VIEW.y}
                width={VIEW.width}
                height={VIEW.height}
                fill="url(#universe-bg)"
              />

              {BACKDROP_STARS.map((star) => (
                <circle
                  key={star.id}
                  cx={star.x}
                  cy={star.y}
                  r={star.r}
                  fill="#ffffff"
                  opacity={star.opacity}
                />
              ))}

              {[35, 70, 105].map((radius) => (
                <circle
                  key={radius}
                  cx={centerX}
                  cy={centerY}
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeDasharray="1.5 4"
                  strokeWidth={0.5}
                />
              ))}
              {showLabels && (
                <g
                  fontSize={4.2}
                  fill="rgba(255,255,255,0.28)"
                  letterSpacing={0.6}
                  textAnchor="middle"
                >
                  <text x={centerX} y={centerY - 37}>
                    MAINSTREAM
                  </text>
                  <text x={centerX} y={centerY - 107}>
                    NICHE
                  </text>
                </g>
              )}

              {showEdges &&
                universe.edges.map((edge) => {
                  const left = nodeById.get(edge.leftUserId);
                  const right = nodeById.get(edge.rightUserId);
                  if (!left || !right) return null;

                  const isHighlighted =
                    activeFocusId !== null &&
                    (edge.leftUserId === activeFocusId ||
                      edge.rightUserId === activeFocusId);
                  const isDimmed = activeFocusId !== null && !isHighlighted;
                  const isBridge =
                    selectedUserIds.length === 2 &&
                    selectedUserIds.includes(edge.leftUserId) &&
                    selectedUserIds.includes(edge.rightUserId);
                  const strength = Math.max(0, Math.min(1, edge.similarity));
                  const x1 = toPlotCoord(left.x);
                  const y1 = toPlotCoord(left.y);
                  const x2 = toPlotCoord(right.x);
                  const y2 = toPlotCoord(right.y);

                  return (
                    <g key={`${edge.leftUserId}-${edge.rightUserId}`}>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={isHighlighted ? "#ffffff" : "#94a3b8"}
                        strokeLinecap="round"
                        strokeOpacity={
                          isHighlighted
                            ? 0.8
                            : isDimmed
                              ? 0.05
                              : 0.14 + strength * 0.4
                        }
                        strokeWidth={
                          isHighlighted ? 1.1 : 0.45 + strength * 0.75
                        }
                        strokeDasharray={
                          edge.isNearestNeighbor ? undefined : "1.2 2.2"
                        }
                        className="transition-[stroke-opacity] duration-200"
                      />
                      {isHighlighted && !isBridge && (
                        <text
                          x={(x1 + x2) / 2}
                          y={(y1 + y2) / 2}
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={5}
                          fontWeight={600}
                          fill="rgba(255,255,255,0.92)"
                          className="pointer-events-none"
                          style={{ ...LABEL_STROKE, strokeWidth: 2.2 }}
                        >
                          {formatRawPercent(edge.similarity)}
                        </text>
                      )}
                    </g>
                  );
                })}

              {primaryNode && secondaryNode && midpoint && (
                <g className="pointer-events-none">
                  <line
                    x1={toPlotCoord(primaryNode.x)}
                    y1={toPlotCoord(primaryNode.y)}
                    x2={toPlotCoord(secondaryNode.x)}
                    y2={toPlotCoord(secondaryNode.y)}
                    stroke="url(#bridge-gradient)"
                    strokeOpacity={0.25}
                    strokeWidth={5}
                    strokeLinecap="round"
                  />
                  <line
                    x1={toPlotCoord(primaryNode.x)}
                    y1={toPlotCoord(primaryNode.y)}
                    x2={toPlotCoord(secondaryNode.x)}
                    y2={toPlotCoord(secondaryNode.y)}
                    stroke="url(#bridge-gradient)"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                  />
                  <g transform={`translate(${midpoint.x}, ${midpoint.y})`}>
                    <circle r={7.5} fill="rgba(253, 230, 138, 0.12)" />
                    <rect
                      x={-3.2}
                      y={-3.2}
                      width={6.4}
                      height={6.4}
                      rx={1}
                      transform="rotate(45)"
                      fill="#fde68a"
                      stroke="#09090b"
                      strokeWidth={1}
                      filter="url(#node-glow)"
                    />
                  </g>
                  <g transform={`translate(${midpoint.x}, ${midpoint.pillY})`}>
                    <rect
                      x={-midpoint.width / 2}
                      y={-4.6}
                      width={midpoint.width}
                      height={9.2}
                      rx={4.6}
                      fill="rgba(9, 9, 11, 0.9)"
                      stroke="rgba(253, 230, 138, 0.55)"
                      strokeWidth={0.6}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={5.4}
                      fontWeight={700}
                      fill="#fde68a"
                    >
                      {midpoint.text}
                    </text>
                  </g>
                </g>
              )}

              <g
                transform={`translate(${centerX}, ${centerY})`}
                className="pointer-events-none"
              >
                <polygon
                  points="0,-4.6 3.8,0 0,4.6 -3.8,0"
                  fill="rgba(255,255,255,0.14)"
                  stroke="rgba(255,255,255,0.7)"
                  strokeWidth={0.8}
                />
                <circle r={0.9} fill="rgba(255,255,255,0.85)" />
                {showLabels && (
                  <text
                    y={11}
                    textAnchor="middle"
                    fontSize={5.2}
                    fill="rgba(255,255,255,0.55)"
                    style={{ ...LABEL_STROKE, strokeWidth: 2 }}
                  >
                    {universe.center.label}
                  </text>
                )}
              </g>

              {universe.nodes.map((node) => {
                const cx = toPlotCoord(node.x);
                const cy = toPlotCoord(node.y);
                const r = getNodeRadius(node.itemCount, maxItems);
                const selectionIndex = selectedUserIds.indexOf(node.userId);
                const isSelected = selectionIndex !== -1;
                const isHovered = hoveredUserId === node.userId;
                const isEmphasized = isSelected || isHovered;
                const isDimmed =
                  focusNeighborhood !== null &&
                  !focusNeighborhood.has(node.userId);
                const placement = labelPlacements[node.userId];
                const showLabel =
                  placement !== undefined &&
                  (isEmphasized || (showLabels && placement.visible));

                return (
                  // biome-ignore lint/a11y/useSemanticElements: interactive SVG node cannot use an HTML button element
                  <g
                    key={node.userId}
                    transform={`translate(${cx}, ${cy})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${isSelected ? "Deselect" : "Select"} ${node.userName}`}
                    aria-pressed={isSelected}
                    opacity={isDimmed ? 0.35 : 1}
                    className="group/node cursor-pointer outline-none transition-opacity duration-200"
                    onClick={() => handleNodeClick(node.userId)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        handleNodeClick(node.userId);
                      }
                    }}
                    onMouseEnter={() => setHoveredUserId(node.userId)}
                    onMouseLeave={() => setHoveredUserId(null)}
                    onFocus={() => setHoveredUserId(node.userId)}
                    onBlur={() => setHoveredUserId(null)}
                  >
                    <circle r={r + 6} fill="transparent" />
                    <circle r={r + 2.6} fill={nodeColor(node.hue, 0.16)} />
                    {isEmphasized && (
                      <circle
                        r={r + 3.6}
                        fill="none"
                        stroke={isSelected ? "#ffffff" : nodeColor(node.hue)}
                        strokeWidth={isSelected ? 1.1 : 0.8}
                        strokeOpacity={isSelected ? 0.95 : 0.8}
                      />
                    )}
                    <circle
                      r={r}
                      fill={nodeColor(node.hue)}
                      stroke="#09090b"
                      strokeWidth={0.9}
                      filter={isEmphasized ? "url(#node-glow)" : undefined}
                    />
                    <circle
                      cx={-r * 0.32}
                      cy={-r * 0.34}
                      r={r * 0.3}
                      fill="#ffffff"
                      opacity={0.28}
                    />
                    <circle
                      r={r + 4.6}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth={0.7}
                      strokeDasharray="1.5 1.5"
                      className="opacity-0 group-focus-visible/node:opacity-100"
                    />
                    {isSelected && (
                      <g
                        transform={`translate(${r * 0.8 + 1}, ${-r * 0.8 - 1})`}
                      >
                        <circle
                          r={3.3}
                          fill="#ffffff"
                          stroke="#09090b"
                          strokeWidth={0.6}
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize={4.4}
                          fontWeight={800}
                          fill="#09090b"
                        >
                          {SELECTION_LETTERS[selectionIndex] ?? ""}
                        </text>
                      </g>
                    )}
                    {showLabel && (
                      <text
                        x={placement.dx}
                        y={placement.dy}
                        textAnchor={placement.anchor}
                        dominantBaseline="central"
                        fontSize={LABEL_FONT_SIZE}
                        fontWeight={isEmphasized ? 700 : 500}
                        fill={
                          isEmphasized ? "#ffffff" : "rgba(244,244,245,0.82)"
                        }
                        className="pointer-events-none"
                        style={LABEL_STROKE}
                      >
                        {isEmphasized
                          ? node.userName
                          : truncateLabel(node.userName)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-white/10 bg-black/40 px-3 py-2 text-[11px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="flex items-end gap-0.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-white/50" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/50" />
                  </span>
                  Profiled titles
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[conic-gradient(from_90deg,#f87171,#facc15,#4ade80,#38bdf8,#a78bfa,#f87171)]" />
                  Taste direction
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-px w-4 bg-slate-400" />
                  Closest match
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 border-t border-dashed border-slate-400" />
                  Strong link
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 text-foreground/70">
                <MousePointerClick className="h-3 w-3" />
                {selectedUserIds.length === 0
                  ? "Click any user to explore"
                  : selectedUserIds.length === 1
                    ? "Click a second user for their midpoint"
                    : "Click another user to swap B"}
              </span>
            </div>
          </div>

          <div className="relative min-h-0">
            <div className="flex flex-col gap-4 rounded-lg border border-white/10 bg-card/50 p-4 xl:absolute xl:inset-0 xl:overflow-hidden">
              {!primaryNode ? (
                <div className="flex h-full flex-col gap-5">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Sparkles className="h-4 w-4 text-blue-400" />
                      Explore Taste Space
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Select one user to inspect their neighborhood, or two to
                      find the exact midpoint between their taste vectors and
                      the titles that bridge both.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Jump in
                    </p>
                    {tightestEdge && tightestLeft && tightestRight && (
                      <ShortcutButton
                        caption="Tightest pair"
                        title={`${tightestLeft.userName} + ${tightestRight.userName}`}
                        trailing={
                          <span className="font-mono text-xs text-emerald-400">
                            {formatRawPercent(tightestEdge.similarity)}
                          </span>
                        }
                        onClick={() =>
                          setSelectedUserIds([
                            tightestLeft.userId,
                            tightestRight.userId,
                          ])
                        }
                      />
                    )}
                    {mostMainstream && (
                      <ShortcutButton
                        caption={`Closest to ${universe.center.label}`}
                        title={mostMainstream.userName}
                        trailing={
                          <Badge variant="secondary" className="text-[11px]">
                            Mainstream
                          </Badge>
                        }
                        onClick={() =>
                          setSelectedUserIds([mostMainstream.userId])
                        }
                      />
                    )}
                    {mostNiche &&
                      mostNiche.userId !== mostMainstream?.userId && (
                        <ShortcutButton
                          caption={`Farthest from ${universe.center.label}`}
                          title={mostNiche.userName}
                          trailing={
                            <Badge variant="outline" className="text-[11px]">
                              Niche
                            </Badge>
                          }
                          onClick={() => setSelectedUserIds([mostNiche.userId])}
                        />
                      )}
                  </div>

                  <div className="mt-auto hidden items-center gap-2 rounded-md border border-dashed border-white/10 px-3 py-2 text-[11px] text-muted-foreground xl:flex">
                    <Orbit className="h-3.5 w-3.5 shrink-0" />
                    Hover a user to light up their strongest links.
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-col gap-2">
                      <UserChip
                        node={primaryNode}
                        letter={secondaryNode ? "A" : undefined}
                      />
                      {secondaryNode && (
                        <UserChip node={secondaryNode} letter="B" />
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 shrink-0"
                      onClick={() => setSelectedUserIds([])}
                      title="Clear selection"
                      aria-label="Clear selection"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>

                  {secondaryNode ? (
                    <div className="rounded-md border border-amber-200/20 bg-amber-200/5 p-3">
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                            <GitCompareArrows className="h-3 w-3" />
                            Pairwise similarity
                          </p>
                          <p className="mt-0.5 text-xs text-amber-100/90">
                            {bridgeSimilarity !== null
                              ? describePair(bridgeSimilarity)
                              : "Not enough data"}
                          </p>
                        </div>
                        <p className="text-2xl font-bold tabular-nums text-amber-200">
                          {bridgeSimilarity !== null
                            ? formatRawPercent(bridgeSimilarity)
                            : "N/A"}
                        </p>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.round(Math.max(0, Math.min(1, bridgeSimilarity ?? 0)) * 100)}%`,
                            backgroundImage: `linear-gradient(90deg, ${nodeColor(primaryNode.hue)}, #fde68a, ${nodeColor(secondaryNode.hue)})`,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 gap-2">
                        <StatTile
                          label="Titles"
                          value={primaryNode.itemCount.toLocaleString()}
                        />
                        <StatTile
                          label="Catalog fit"
                          value={
                            primaryNode.catalogSimilarity !== null
                              ? formatRawPercent(primaryNode.catalogSimilarity)
                              : "N/A"
                          }
                        />
                        <StatTile
                          label="From center"
                          value={`#${primaryRank} of ${centerRanking.length}`}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {primaryNode.nearestNeighbor && (
                          <ShortcutButton
                            caption="Taste twin"
                            title={primaryNode.nearestNeighbor.userName}
                            trailing={
                              <span className="font-mono text-xs text-emerald-400">
                                {formatRawPercent(
                                  primaryNode.nearestNeighbor.similarity,
                                )}
                              </span>
                            }
                            onClick={() =>
                              setSelectedUserIds([
                                primaryNode.userId,
                                primaryNode.nearestNeighbor?.userId ?? "",
                              ])
                            }
                          />
                        )}
                        {primaryNode.farthestNeighbor &&
                          primaryNode.farthestNeighbor.userId !==
                            primaryNode.nearestNeighbor?.userId && (
                            <ShortcutButton
                              caption="Taste opposite"
                              title={primaryNode.farthestNeighbor.userName}
                              trailing={
                                <span className="font-mono text-xs text-amber-400">
                                  {formatRawPercent(
                                    primaryNode.farthestNeighbor.similarity,
                                  )}
                                </span>
                              }
                              onClick={() =>
                                setSelectedUserIds([
                                  primaryNode.userId,
                                  primaryNode.farthestNeighbor?.userId ?? "",
                                ])
                              }
                            />
                          )}
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-3">
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <Tag className="h-3.5 w-3.5 text-blue-400" />
                      {secondaryNode
                        ? "Titles at the midpoint"
                        : "Closest catalog titles"}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Switch
                        id="universe-unwatched"
                        checked={unwatchedOnly}
                        onCheckedChange={setUnwatchedOnly}
                      />
                      <Label
                        htmlFor="universe-unwatched"
                        className="cursor-pointer text-[11px] text-muted-foreground"
                      >
                        Unwatched
                      </Label>
                    </div>
                  </div>

                  <div
                    className={cn(
                      "-mr-2 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-2 transition-opacity",
                      isPending && regionItems.length > 0 && "opacity-50",
                    )}
                    aria-busy={isPending}
                  >
                    {isPending && regionItems.length === 0 ? (
                      ["a", "b", "c", "d"].map((key) => (
                        <div
                          key={key}
                          className="flex items-center gap-2.5 rounded-md border border-white/5 p-1.5"
                        >
                          <Skeleton className="h-12 w-8 shrink-0 rounded" />
                          <div className="flex-1 space-y-1.5">
                            <Skeleton className="h-3 w-3/4" />
                            <Skeleton className="h-2.5 w-1/2" />
                          </div>
                          <Skeleton className="h-4 w-9 rounded-full" />
                        </div>
                      ))
                    ) : regionItems.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        No matching titles found in this region.
                      </p>
                    ) : (
                      regionItems.map((entry) => {
                        const calibrated = scaleTasteSimilarity(
                          entry.blendSimilarity,
                        );
                        const showSplit =
                          secondaryNode !== null &&
                          entry.userMatches.length === 2;
                        return (
                          <Link
                            key={entry.item.id}
                            href={`/servers/${server.id}/library/${entry.item.id}`}
                            className="group flex items-center gap-2.5 rounded-md border border-white/10 bg-background/50 p-1.5 transition-colors hover:border-primary/40 hover:bg-white/5"
                          >
                            <Poster
                              item={entry.item}
                              server={server}
                              width={64}
                              height={96}
                              className="h-12 w-8 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-medium group-hover:text-primary">
                                {entry.item.name}
                              </p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {entry.item.type}
                                {entry.item.productionYear
                                  ? ` · ${entry.item.productionYear}`
                                  : ""}
                              </p>
                              {showSplit && (
                                <p className="mt-0.5 flex items-center gap-2 text-[10px] tabular-nums text-muted-foreground">
                                  {entry.userMatches.map((match) => {
                                    const matchNode = nodeById.get(
                                      match.userId,
                                    );
                                    return (
                                      <span
                                        key={match.userId}
                                        className="inline-flex items-center gap-1"
                                        title={matchNode?.userName}
                                      >
                                        <span
                                          className="h-1.5 w-1.5 rounded-full"
                                          style={{
                                            backgroundColor: nodeColor(
                                              matchNode?.hue ?? 210,
                                            ),
                                          }}
                                        />
                                        {formatTasteMatchPercent(
                                          match.similarity,
                                        )}
                                        %
                                      </span>
                                    );
                                  })}
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-0.5">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "border-white/10 px-1.5 py-0 text-[11px] tabular-nums",
                                  getTasteSimilarityColor(calibrated),
                                )}
                              >
                                {formatTasteMatchPercent(entry.blendSimilarity)}
                                %
                              </Badge>
                              {!unwatchedOnly &&
                                entry.userMatches.some((m) => m.hasWatched) && (
                                  <span
                                    className="flex items-center gap-0.5 text-[10px] text-muted-foreground"
                                    title="Watched by a selected user"
                                  >
                                    <Eye className="h-2.5 w-2.5" />
                                    Seen
                                  </span>
                                )}
                            </div>
                          </Link>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
