"use client";

import {
  Compass,
  Eye,
  GitCompareArrows,
  Loader2,
  Sparkles,
  Tag,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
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
  makeUserPairKey,
  type TasteUniverseData,
  type TasteUniverseNode,
} from "@/lib/taste-universe";
import type { ServerPublic } from "@/lib/types";
import { cn } from "@/lib/utils";

interface TasteUniverseMapProps {
  server: ServerPublic;
  universe: TasteUniverseData;
}

const PLOT_RADIUS = 100;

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

  const { mostMainstream, mostNiche } = useMemo(() => {
    if (universe.nodes.length === 0) {
      return { mostMainstream: null, mostNiche: null };
    }
    const sorted = [...universe.nodes].sort(
      (a, b) => a.distanceFromCenter - b.distanceFromCenter,
    );
    return {
      mostMainstream: sorted[0] ?? null,
      mostNiche: sorted[sorted.length - 1] ?? null,
    };
  }, [universe.nodes]);

  const bridgeSimilarity = useMemo(() => {
    if (!primaryNode || !secondaryNode) return null;
    const key = makeUserPairKey(primaryNode.userId, secondaryNode.userId);
    return universe.pairSimilarities[key] ?? null;
  }, [primaryNode, secondaryNode, universe.pairSimilarities]);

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
      if (prev.length === 1) {
        return [prev[0], userId];
      }
      return [prev[0], userId];
    });
  };

  const centerX = toPlotCoord(universe.center.x);
  const centerY = toPlotCoord(universe.center.y);
  const variancePct = Math.round(universe.varianceExplained * 100);

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Compass className="h-5 w-5 text-primary" />
            2D Taste Universe
          </CardTitle>
          <CardDescription>
            Users projected from high-dimensional taste embeddings. Closer dots
            share stronger taste; click two users to explore their midpoint.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="secondary" className="font-mono text-xs">
            2D variance: {variancePct}%
          </Badge>
          <div className="flex items-center gap-1.5">
            <Switch
              id="universe-edges"
              checked={showEdges}
              onCheckedChange={setShowEdges}
            />
            <Label htmlFor="universe-edges" className="text-xs cursor-pointer">
              Links
            </Label>
          </div>
          <div className="flex items-center gap-1.5">
            <Switch
              id="universe-labels"
              checked={showLabels}
              onCheckedChange={setShowLabels}
            />
            <Label htmlFor="universe-labels" className="text-xs cursor-pointer">
              Labels
            </Label>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="relative overflow-hidden rounded-lg border bg-zinc-950/80">
            <svg
              viewBox="-155 -125 310 250"
              className="h-[380px] w-full select-none sm:h-[440px]"
              role="img"
              aria-label="2D Taste Universe map of user taste profiles"
            >
              <defs>
                <radialGradient id="universe-bg" cx="50%" cy="50%" r="60%">
                  <stop offset="0%" stopColor="rgba(59, 130, 246, 0.14)" />
                  <stop offset="55%" stopColor="rgba(168, 85, 247, 0.05)" />
                  <stop offset="100%" stopColor="rgba(9, 9, 11, 0)" />
                </radialGradient>
                <filter
                  id="node-glow"
                  x="-50%"
                  y="-50%"
                  width="200%"
                  height="200%"
                >
                  <feGaussianBlur stdDeviation="2.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <rect
                x="-155"
                y="-125"
                width="310"
                height="250"
                fill="url(#universe-bg)"
              />

              {/* Concentric rings centered on the catalog/taste reference */}
              {[35, 70, 105].map((radius) => (
                <circle
                  key={radius}
                  cx={centerX}
                  cy={centerY}
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.07)"
                  strokeDasharray="2.5 3.5"
                  strokeWidth={0.6}
                />
              ))}
              <line
                x1={centerX - 115}
                y1={centerY}
                x2={centerX + 115}
                y2={centerY}
                stroke="rgba(255,255,255,0.05)"
                strokeWidth={0.5}
              />
              <line
                x1={centerX}
                y1={centerY - 115}
                x2={centerX}
                y2={centerY + 115}
                stroke="rgba(255,255,255,0.05)"
                strokeWidth={0.5}
              />

              {/* Neighbor edges */}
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
                  const baseOpacity = Math.max(
                    0.12,
                    Math.min(0.55, edge.similarity * 0.7),
                  );

                  return (
                    <line
                      key={`${edge.leftUserId}-${edge.rightUserId}`}
                      x1={toPlotCoord(left.x)}
                      y1={toPlotCoord(left.y)}
                      x2={toPlotCoord(right.x)}
                      y2={toPlotCoord(right.y)}
                      stroke={
                        isHighlighted
                          ? "rgba(255,255,255,0.75)"
                          : "rgba(148,163,184,0.8)"
                      }
                      strokeOpacity={
                        isHighlighted ? 0.85 : isDimmed ? 0.06 : baseOpacity
                      }
                      strokeWidth={
                        isHighlighted ? 1.4 : edge.isNearestNeighbor ? 0.9 : 0.6
                      }
                    />
                  );
                })}

              {/* 2-User Bridge + Midpoint marker */}
              {primaryNode && secondaryNode && (
                <g>
                  <line
                    x1={toPlotCoord(primaryNode.x)}
                    y1={toPlotCoord(primaryNode.y)}
                    x2={toPlotCoord(secondaryNode.x)}
                    y2={toPlotCoord(secondaryNode.y)}
                    stroke="rgba(250, 204, 21, 0.9)"
                    strokeWidth={1.8}
                    strokeDasharray="4 3"
                  />
                  {(() => {
                    const midX =
                      (toPlotCoord(primaryNode.x) +
                        toPlotCoord(secondaryNode.x)) /
                      2;
                    const midY =
                      (toPlotCoord(primaryNode.y) +
                        toPlotCoord(secondaryNode.y)) /
                      2;
                    return (
                      <g transform={`translate(${midX}, ${midY})`}>
                        <circle
                          r={6}
                          fill="rgba(250, 204, 21, 0.2)"
                          stroke="rgba(250, 204, 21, 0.9)"
                          strokeWidth={1}
                        />
                        <circle r={2.3} fill="#facc15" />
                        {bridgeSimilarity !== null && (
                          <text
                            y={-9}
                            textAnchor="middle"
                            fontSize={6.5}
                            fontWeight={700}
                            fill="#fef08a"
                            style={{
                              paintOrder: "stroke",
                              stroke: "#09090b",
                              strokeWidth: 2.5,
                            }}
                          >
                            Midpoint · {formatRawPercent(bridgeSimilarity)}
                          </text>
                        )}
                      </g>
                    );
                  })()}
                </g>
              )}

              {/* Catalog / Centroid origin marker */}
              <g transform={`translate(${centerX}, ${centerY})`}>
                <polygon
                  points="0,-5 4.2,0 0,5 -4.2,0"
                  fill="rgba(255,255,255,0.18)"
                  stroke="rgba(255,255,255,0.75)"
                  strokeWidth={0.9}
                />
                {showLabels && (
                  <text
                    y={10.5}
                    textAnchor="middle"
                    fontSize={5.5}
                    fill="rgba(255,255,255,0.55)"
                    style={{
                      paintOrder: "stroke",
                      stroke: "#09090b",
                      strokeWidth: 2,
                    }}
                  >
                    {universe.center.label}
                  </text>
                )}
              </g>

              {/* User nodes */}
              {universe.nodes.map((node) => {
                const cx = toPlotCoord(node.x);
                const cy = toPlotCoord(node.y);
                const r = getNodeRadius(node.itemCount, maxItems);
                const isSelected = selectedUserIds.includes(node.userId);
                const isHovered = hoveredUserId === node.userId;
                const fillColor = `hsl(${Math.round(node.hue)}, 75%, 60%)`;
                const haloColor = `hsla(${Math.round(node.hue)}, 80%, 60%, 0.28)`;
                const labelOffsetY = node.y < 0 ? -(r + 4.5) : r + 9.5;

                return (
                  // biome-ignore lint/a11y/useSemanticElements: interactive SVG node cannot use an HTML button element
                  <g
                    key={node.userId}
                    transform={`translate(${cx}, ${cy})`}
                    role="button"
                    tabIndex={0}
                    aria-label={`Select ${node.userName}`}
                    aria-pressed={isSelected}
                    className="cursor-pointer outline-none"
                    onClick={() => handleNodeClick(node.userId)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        handleNodeClick(node.userId);
                      }
                    }}
                    onMouseEnter={() => setHoveredUserId(node.userId)}
                    onMouseLeave={() => setHoveredUserId(null)}
                  >
                    {(isSelected || isHovered) && (
                      <circle
                        r={r + 4.5}
                        fill={haloColor}
                        stroke={isSelected ? "#ffffff" : fillColor}
                        strokeWidth={isSelected ? 1.2 : 0.8}
                      />
                    )}
                    <circle
                      r={r}
                      fill={fillColor}
                      stroke={isSelected ? "#ffffff" : "#09090b"}
                      strokeWidth={isSelected ? 1.4 : 1}
                      filter={
                        isSelected || isHovered ? "url(#node-glow)" : undefined
                      }
                    />
                    {(showLabels || isSelected || isHovered) && (
                      <text
                        y={labelOffsetY}
                        textAnchor="middle"
                        fontSize={isSelected || isHovered ? 7.2 : 6.2}
                        fontWeight={isSelected || isHovered ? 700 : 500}
                        fill={
                          isSelected || isHovered
                            ? "#ffffff"
                            : "rgba(244,244,245,0.88)"
                        }
                        style={{
                          paintOrder: "stroke",
                          stroke: "#09090b",
                          strokeWidth: 2.6,
                          strokeLinejoin: "round",
                        }}
                      >
                        {node.userName}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-zinc-950/70 px-3 py-2 text-[11px] text-muted-foreground">
              <span>Node size = profiled titles · Hue = taste direction</span>
              <span>
                {selectedUserIds.length === 0
                  ? "Click any user to explore"
                  : selectedUserIds.length === 1
                    ? "Click a second user to inspect their midpoint"
                    : "Showing midpoint between selected pair"}
              </span>
            </div>
          </div>

          {/* Right inspector panel */}
          <div className="flex flex-col gap-4 rounded-lg border bg-card/50 p-4">
            {!primaryNode ? (
              <div className="flex h-full flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Sparkles className="h-4 w-4 text-primary" />
                    Explore Taste Space
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Select one user to inspect their neighborhood, or select two
                    users to calculate the exact midpoint between their taste
                    vectors and discover titles that bridge both of them.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {mostMainstream && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedUserIds([mostMainstream.userId])
                      }
                      className="flex w-full items-center justify-between rounded-md border bg-background/60 px-3 py-2 text-left transition-colors hover:border-primary/50"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] text-muted-foreground">
                          Closest to {universe.center.label}
                        </p>
                        <p className="truncate text-sm font-medium">
                          {mostMainstream.userName}
                        </p>
                      </div>
                      <Badge variant="secondary" className="text-[11px]">
                        Mainstream
                      </Badge>
                    </button>
                  )}

                  {mostNiche && mostNiche.userId !== mostMainstream?.userId && (
                    <button
                      type="button"
                      onClick={() => setSelectedUserIds([mostNiche.userId])}
                      className="flex w-full items-center justify-between rounded-md border bg-background/60 px-3 py-2 text-left transition-colors hover:border-primary/50"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] text-muted-foreground">
                          Farthest from {universe.center.label}
                        </p>
                        <p className="truncate text-sm font-medium">
                          {mostNiche.userName}
                        </p>
                      </div>
                      <Badge variant="outline" className="text-[11px]">
                        Niche
                      </Badge>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="gap-1.5 border-white/20"
                      >
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: `hsl(${Math.round(primaryNode.hue)}, 75%, 60%)`,
                          }}
                        />
                        {primaryNode.userName}
                      </Badge>
                      {secondaryNode && (
                        <>
                          <GitCompareArrows className="h-3.5 w-3.5 text-muted-foreground" />
                          <Badge
                            variant="outline"
                            className="gap-1.5 border-white/20"
                          >
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{
                                backgroundColor: `hsl(${Math.round(secondaryNode.hue)}, 75%, 60%)`,
                              }}
                            />
                            {secondaryNode.userName}
                          </Badge>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {secondaryNode && bridgeSimilarity !== null
                        ? `Pairwise taste similarity: ${formatRawPercent(bridgeSimilarity)}`
                        : `${primaryNode.itemCount} embedded titles profiled`}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 shrink-0"
                    onClick={() => setSelectedUserIds([])}
                    title="Clear selection"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>

                {/* Single-user neighbor shortcuts */}
                {!secondaryNode && (
                  <div className="grid grid-cols-2 gap-2">
                    {primaryNode.nearestNeighbor && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedUserIds([
                            primaryNode.userId,
                            primaryNode.nearestNeighbor?.userId ?? "",
                          ])
                        }
                        className="rounded-md border bg-background/60 p-2 text-left transition-colors hover:border-primary/50"
                      >
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          Taste Twin
                        </p>
                        <p className="truncate text-xs font-semibold">
                          {primaryNode.nearestNeighbor.userName}
                        </p>
                        <p className="text-[11px] text-emerald-400">
                          {formatRawPercent(
                            primaryNode.nearestNeighbor.similarity,
                          )}
                        </p>
                      </button>
                    )}
                    {primaryNode.farthestNeighbor &&
                      primaryNode.farthestNeighbor.userId !==
                        primaryNode.nearestNeighbor?.userId && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedUserIds([
                              primaryNode.userId,
                              primaryNode.farthestNeighbor?.userId ?? "",
                            ])
                          }
                          className="rounded-md border bg-background/60 p-2 text-left transition-colors hover:border-primary/50"
                        >
                          <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            Taste Opposite
                          </p>
                          <p className="truncate text-xs font-semibold">
                            {primaryNode.farthestNeighbor.userName}
                          </p>
                          <p className="text-[11px] text-amber-400">
                            {formatRawPercent(
                              primaryNode.farthestNeighbor.similarity,
                            )}
                          </p>
                        </button>
                      )}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 border-t pt-3">
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    <Tag className="h-3.5 w-3.5 text-primary" />
                    {secondaryNode
                      ? "Titles at Midpoint"
                      : "Closest Catalog Titles"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Switch
                      id="universe-unwatched"
                      checked={unwatchedOnly}
                      onCheckedChange={setUnwatchedOnly}
                    />
                    <Label
                      htmlFor="universe-unwatched"
                      className="text-[11px] text-muted-foreground cursor-pointer"
                    >
                      Unwatched
                    </Label>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  {isPending ? (
                    <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Querying taste neighborhood...
                    </div>
                  ) : regionItems.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No matching titles found in this region.
                    </p>
                  ) : (
                    regionItems.map((entry) => {
                      const calibrated = scaleTasteSimilarity(
                        entry.blendSimilarity,
                      );
                      return (
                        <Link
                          key={entry.item.id}
                          href={`/servers/${server.id}/library/${entry.item.id}`}
                          className="group flex items-center gap-2.5 rounded-md border bg-background/50 p-1.5 transition-colors hover:border-primary/50"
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
                              {secondaryNode && entry.userMatches.length === 2
                                ? ` · ${entry.userMatches
                                    .map((match) => {
                                      const u = nodeById.get(match.userId);
                                      return `${u?.userName.slice(0, 8) ?? ""}: ${formatTasteMatchPercent(match.similarity)}%`;
                                    })
                                    .join(" / ")}`
                                : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-0.5">
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[11px] px-1.5 py-0",
                                getTasteSimilarityColor(calibrated),
                              )}
                            >
                              {formatTasteMatchPercent(entry.blendSimilarity)}%
                            </Badge>
                            {!unwatchedOnly &&
                              entry.userMatches.some((m) => m.hasWatched) && (
                                <span
                                  className="flex items-center gap-0.5 text-[10px] text-muted-foreground"
                                  title="Watched by selected user"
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
              </div>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
