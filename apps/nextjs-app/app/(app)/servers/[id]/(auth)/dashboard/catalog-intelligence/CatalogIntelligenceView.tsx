"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  Gem,
  HardDrive,
  Scale,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import Link from "next/link";
import { Poster } from "@/app/(app)/servers/[id]/(auth)/dashboard/Poster";
import { FormattedDate } from "@/components/FormattedDate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useQueryParams } from "@/hooks/useQueryParams";
import {
  type CatalogIntelligenceType,
  classifyAudienceAlignment,
  formatStorageBytes,
  type GenreGapEntry,
} from "@/lib/catalog-intelligence";
import type {
  AudienceGapItem,
  CatalogIntelligenceResult,
} from "@/lib/db/catalog-intelligence";
import {
  formatTasteMatchPercent,
  getTasteSimilarityColor,
  scaleTasteSimilarity,
} from "@/lib/taste-similarity";
import type { ServerPublic } from "@/lib/types";
import { cn } from "@/lib/utils";

interface CatalogIntelligenceViewProps {
  data: CatalogIntelligenceResult;
  itemType: CatalogIntelligenceType;
  server: ServerPublic;
}

const TYPE_OPTIONS: Array<{ value: CatalogIntelligenceType; label: string }> = [
  { value: "all", label: "All Titles" },
  { value: "Movie", label: "Movies" },
  { value: "Series", label: "Series" },
];

function GenreGapList({
  genres,
  tone,
}: {
  genres: GenreGapEntry[];
  tone: "craved" | "oversupplied";
}) {
  if (genres.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        Not enough distinct genre signal yet.
      </p>
    );
  }

  const maxAbsScore = genres.reduce(
    (max, entry) => Math.max(max, Math.abs(entry.netScore)),
    0.01,
  );

  return (
    <div className="space-y-2.5">
      {genres.map((entry) => {
        const widthPct = Math.max(
          10,
          Math.round((Math.abs(entry.netScore) / maxAbsScore) * 100),
        );
        return (
          <div key={entry.genre} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">{entry.genre}</span>
              <span className="text-muted-foreground">
                {Math.round(entry.catalogShare * 100)}% of library
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className={cn(
                  "h-full rounded-full",
                  tone === "craved" ? "bg-emerald-500/80" : "bg-amber-500/80",
                )}
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function GapItemList({
  items,
  server,
}: {
  items: AudienceGapItem[];
  server: ServerPublic;
}) {
  if (items.length === 0) {
    return (
      <p className="py-4 text-center text-xs text-muted-foreground">
        No representative titles available.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {items.map(({ item, isWatched }) => (
        <Link
          key={item.id}
          href={`/servers/${server.id}/library/${item.id}`}
          className="group flex items-center gap-3 rounded-md border bg-background/50 p-2 transition-colors hover:border-primary/50"
        >
          <Poster
            item={item}
            server={server}
            width={64}
            height={96}
            className="h-12 w-8 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium group-hover:text-primary">
              {item.name}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {item.type}
              {item.productionYear ? ` · ${item.productionYear}` : ""}
              {item.genres && item.genres.length > 0
                ? ` · ${item.genres.slice(0, 2).join(", ")}`
                : ""}
            </p>
          </div>
          <Badge
            variant={isWatched ? "secondary" : "outline"}
            className="shrink-0 text-[11px]"
          >
            {isWatched ? "Watched" : "Unwatched"}
          </Badge>
        </Link>
      ))}
    </div>
  );
}

export function CatalogIntelligenceView({
  data,
  itemType,
  server,
}: CatalogIntelligenceViewProps) {
  const { updateQueryParams, isLoading } = useQueryParams();
  const alignmentSummary = classifyAudienceAlignment(
    data.audienceGap.alignment,
  );
  const alignmentPct =
    data.audienceGap.alignment !== null
      ? Math.round(Math.max(0, Math.min(1, data.audienceGap.alignment)) * 100)
      : null;

  const unwatchedShare =
    data.embeddedCatalogCount > 0
      ? Math.round(
          (data.unwatchedEmbeddedCount / data.embeddedCatalogCount) * 100,
        )
      : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Active Taste Profiles
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{data.activeUserCount}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Users powering audience signals
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Unwatched Catalog
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              {data.unwatchedEmbeddedCount.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {unwatchedShare}% of {data.embeddedCatalogCount.toLocaleString()}{" "}
              embedded titles
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Library ↔ Audience Alignment
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <p className="text-3xl font-bold">
                {alignmentPct !== null ? `${alignmentPct}%` : "N/A"}
              </p>
              <Badge
                variant="outline"
                className={alignmentSummary.badgeClassName}
              >
                {alignmentSummary.label}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Collective taste vs. catalog centroid
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Dead-Weight Footprint
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              {data.totalDeadWeightBytes > 0
                ? formatStorageBytes(data.totalDeadWeightBytes)
                : `${data.deadWeight.length}`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {data.totalDeadWeightBytes > 0
                ? `Across top ${data.deadWeight.length} lowest-match unwatched titles`
                : "Lowest-match unwatched candidates"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="hidden-gems" className="w-full space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <TabsList className="w-full sm:w-auto">
            <TabsTrigger value="hidden-gems" className="gap-1.5">
              <Gem className="h-3.5 w-3.5" />
              Hidden Gems
            </TabsTrigger>
            <TabsTrigger value="dead-weight" className="gap-1.5">
              <Trash2 className="h-3.5 w-3.5" />
              Dead Weight
            </TabsTrigger>
            <TabsTrigger value="audience-gap" className="gap-1.5">
              <Scale className="h-3.5 w-3.5" />
              Library vs. Audience
            </TabsTrigger>
          </TabsList>

          <div className="flex items-center gap-1.5">
            {TYPE_OPTIONS.map((option) => (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={itemType === option.value ? "default" : "outline"}
                className="h-8 px-3 text-xs"
                disabled={isLoading}
                onClick={() =>
                  updateQueryParams({
                    type: option.value === "all" ? null : option.value,
                  })
                }
              >
                {option.label}
              </Button>
            ))}
          </div>
        </div>

        {/* Tab 1: Hidden Gems Nobody Has Touched */}
        <TabsContent value="hidden-gems">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Gem className="h-5 w-5 text-emerald-400" />
                Hidden Gems Nobody Has Touched
              </CardTitle>
              <CardDescription>
                Unwatched titles with the strongest collective appeal across
                your server&apos;s active taste profiles — ideal candidates to
                highlight or add to a promoted watchlist.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.hiddenGems.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No unwatched hidden gems found for the current filter.
                </p>
              ) : (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Title</TableHead>
                        <TableHead className="text-center">
                          Interested Viewers
                        </TableHead>
                        <TableHead className="text-center">Avg Match</TableHead>
                        <TableHead className="text-right">
                          Strongest Fan
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.hiddenGems.map((gem) => {
                        const avgCalibrated = scaleTasteSimilarity(
                          gem.avgSimilarity,
                        );
                        const bestCalibrated = scaleTasteSimilarity(
                          gem.bestSimilarity,
                        );
                        return (
                          <TableRow key={gem.item.id}>
                            <TableCell>
                              <Link
                                href={`/servers/${server.id}/library/${gem.item.id}`}
                                className="group flex items-center gap-3"
                              >
                                <Poster
                                  item={gem.item}
                                  server={server}
                                  width={64}
                                  height={96}
                                  className="h-14 w-10 shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="truncate font-medium group-hover:text-primary">
                                    {gem.item.name}
                                  </p>
                                  <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                    <span>
                                      {gem.item.type}
                                      {gem.item.productionYear
                                        ? ` · ${gem.item.productionYear}`
                                        : ""}
                                    </span>
                                    {gem.item.communityRating !== null &&
                                      gem.item.communityRating > 0 && (
                                        <span className="inline-flex items-center gap-0.5 text-amber-400">
                                          ·
                                          <Star className="h-3 w-3 fill-amber-400" />
                                          {gem.item.communityRating.toFixed(1)}
                                        </span>
                                      )}
                                    {gem.item.genres &&
                                      gem.item.genres.length > 0 && (
                                        <span>
                                          ·{" "}
                                          {gem.item.genres
                                            .slice(0, 2)
                                            .join(", ")}
                                        </span>
                                      )}
                                  </p>
                                </div>
                              </Link>
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge variant="secondary" className="gap-1">
                                <Users className="h-3 w-3" />
                                {gem.interestedUserCount} /{" "}
                                {gem.accessibleUserCount}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-center">
                              <Badge
                                variant="outline"
                                className={getTasteSimilarityColor(
                                  avgCalibrated,
                                )}
                              >
                                {formatTasteMatchPercent(gem.avgSimilarity)}%
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {gem.topUserName ? (
                                <div className="flex flex-col items-end">
                                  <span className="text-sm font-medium">
                                    {gem.topUserName}
                                  </span>
                                  <span
                                    className={cn(
                                      "text-xs",
                                      getTasteSimilarityColor(bestCalibrated),
                                    )}
                                  >
                                    {formatTasteMatchPercent(
                                      gem.bestSimilarity,
                                    )}
                                    % match
                                  </span>
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  —
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 2: Catalog Dead Weight */}
        <TabsContent value="dead-weight">
          <Card>
            <CardHeader>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Trash2 className="h-5 w-5 text-amber-400" />
                    Catalog Dead Weight (Cleanup Candidates)
                  </CardTitle>
                  <CardDescription>
                    Unwatched titles whose highest similarity across every
                    active user on the server is lowest — nobody&apos;s taste
                    profile points toward them.
                  </CardDescription>
                </div>
                {data.totalDeadWeightBytes > 0 && (
                  <Badge
                    variant="outline"
                    className="gap-1.5 self-start border-amber-500/40 bg-amber-500/10 text-amber-300"
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    {formatStorageBytes(data.totalDeadWeightBytes)} listed
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {data.deadWeight.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No unwatched dead-weight candidates found.
                </p>
              ) : (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Title</TableHead>
                        <TableHead className="text-center">
                          Best Match on Server
                        </TableHead>
                        <TableHead className="text-center">Added</TableHead>
                        <TableHead className="text-right">Size</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.deadWeight.map((entry) => (
                        <TableRow key={entry.item.id}>
                          <TableCell>
                            <Link
                              href={`/servers/${server.id}/library/${entry.item.id}`}
                              className="group flex items-center gap-3"
                            >
                              <Poster
                                item={entry.item}
                                server={server}
                                width={64}
                                height={96}
                                className="h-14 w-10 shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-medium group-hover:text-primary">
                                  {entry.item.name}
                                </p>
                                <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                                  <span>
                                    {entry.item.type}
                                    {entry.item.productionYear
                                      ? ` · ${entry.item.productionYear}`
                                      : ""}
                                  </span>
                                  {entry.item.communityRating !== null &&
                                    entry.item.communityRating > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-amber-400">
                                        ·
                                        <Star className="h-3 w-3 fill-amber-400" />
                                        {entry.item.communityRating.toFixed(1)}
                                      </span>
                                    )}
                                  {entry.item.genres &&
                                    entry.item.genres.length > 0 && (
                                      <span>
                                        ·{" "}
                                        {entry.item.genres
                                          .slice(0, 2)
                                          .join(", ")}
                                      </span>
                                    )}
                                </p>
                              </div>
                            </Link>
                          </TableCell>
                          <TableCell className="text-center">
                            <div className="flex flex-col items-center gap-0.5">
                              <Badge
                                variant="outline"
                                className="text-muted-foreground"
                              >
                                {formatTasteMatchPercent(entry.maxSimilarity)}%
                              </Badge>
                              {entry.bestUserName && (
                                <span className="text-[11px] text-muted-foreground">
                                  {entry.bestUserName}
                                </span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-center text-xs text-muted-foreground">
                            {entry.dateCreated ? (
                              <FormattedDate
                                date={entry.dateCreated}
                                format="date"
                              />
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            {formatStorageBytes(entry.sizeBytes)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Tab 3: Library vs. Audience Gap */}
        <TabsContent value="audience-gap">
          <div className="flex flex-col gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Scale className="h-5 w-5 text-primary" />
                  Library vs. Audience Gap
                </CardTitle>
                <CardDescription>
                  {alignmentSummary.description}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-6 lg:grid-cols-2">
                  <div className="space-y-4 rounded-lg border bg-card/50 p-4">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-emerald-400">
                        <ArrowUpRight className="h-4 w-4" />
                        Audience Craves More Of
                      </h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Directions where active users pull strongest away from
                        your library&apos;s average catalog.
                      </p>
                    </div>
                    <GenreGapList
                      genres={data.audienceGap.cravedGenres}
                      tone="craved"
                    />
                    <div className="pt-2">
                      <p className="mb-2 text-xs font-medium text-muted-foreground">
                        Representative Titles
                      </p>
                      <GapItemList
                        items={data.audienceGap.cravedItems}
                        server={server}
                      />
                    </div>
                  </div>

                  <div className="space-y-4 rounded-lg border bg-card/50 p-4">
                    <div>
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-400">
                        <ArrowDownRight className="h-4 w-4" />
                        Overrepresented in Library
                      </h3>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Corners of your catalog that are heavily stocked
                        relative to what active viewers actually gravitate
                        toward.
                      </p>
                    </div>
                    <GenreGapList
                      genres={data.audienceGap.oversuppliedGenres}
                      tone="oversupplied"
                    />
                    <div className="pt-2">
                      <p className="mb-2 text-xs font-medium text-muted-foreground">
                        Representative Titles
                      </p>
                      <GapItemList
                        items={data.audienceGap.oversuppliedItems}
                        server={server}
                      />
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
