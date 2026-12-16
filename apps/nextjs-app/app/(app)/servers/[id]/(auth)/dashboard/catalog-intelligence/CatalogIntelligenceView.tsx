"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  EyeOff,
  Gem,
  HardDrive,
  type LucideIcon,
  Scale,
  Star,
  Trash2,
  Users,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Poster } from "@/app/(app)/servers/[id]/(auth)/dashboard/Poster";
import { FormattedDate } from "@/components/FormattedDate";
import { Badge } from "@/components/ui/badge";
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
  DeadWeightItem,
  HiddenGemItem,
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

const KPI_TONES = {
  blue: "bg-blue-500/10 text-blue-400",
  purple: "bg-purple-500/10 text-purple-400",
  emerald: "bg-emerald-500/10 text-emerald-400",
  amber: "bg-amber-500/10 text-amber-400",
};

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function KpiCard({
  icon: Icon,
  label,
  tone,
  hint,
  children,
  footer,
}: {
  icon: LucideIcon;
  label: string;
  tone: keyof typeof KPI_TONES;
  hint: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Card className="gap-3 py-5">
      <CardHeader className="flex flex-row items-center justify-between gap-2 px-5">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
        <div className={cn("rounded-md p-1.5", KPI_TONES[tone])}>
          <Icon className="h-4 w-4" />
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col px-5">
        {children}
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
        {footer ? <div className="mt-auto pt-3">{footer}</div> : null}
      </CardContent>
    </Card>
  );
}

function Meter({
  percent,
  barClassName,
  className,
}: {
  percent: number;
  barClassName: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-white/10",
        className,
      )}
    >
      <div
        className={cn("h-full rounded-full", barClassName)}
        style={{ width: `${clampPercent(percent)}%` }}
      />
    </div>
  );
}

/**
 * Alignment thresholds (40% / 70%) drawn as bands so the marker shows how
 * close the server sits to the next classification.
 */
function AlignmentScale({ percent }: { percent: number | null }) {
  return (
    <div>
      <div className="relative py-1">
        <div className="flex h-1.5 gap-px overflow-hidden rounded-full">
          <div className="w-[40%] bg-amber-500/45" />
          <div className="w-[30%] bg-blue-500/45" />
          <div className="w-[30%] bg-emerald-500/45" />
        </div>
        {percent !== null && (
          <div
            className="absolute top-1/2 h-3.5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_2px_rgba(0,0,0,0.6)]"
            style={{ left: `${Math.max(1, Math.min(99, percent))}%` }}
          />
        )}
      </div>
      <div className="mt-0.5 flex text-[10px] text-muted-foreground">
        <span className="w-[40%]">Specialized</span>
        <span className="w-[30%]">Drifting</span>
        <span className="w-[30%] text-right">Aligned</span>
      </div>
    </div>
  );
}

function TitleCell({
  item,
  rank,
  server,
}: {
  item: HiddenGemItem["item"];
  rank: number;
  server: ServerPublic;
}) {
  const hasRating = item.communityRating !== null && item.communityRating > 0;

  return (
    <Link
      href={`/servers/${server.id}/library/${item.id}`}
      className="group flex min-w-0 items-center gap-3"
    >
      <span className="hidden w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground sm:block">
        {rank}
      </span>
      <Poster
        item={item}
        server={server}
        width={64}
        height={96}
        className="h-14 w-10 shrink-0 shadow-md shadow-black/40"
      />
      <div className="min-w-0">
        <p className="truncate font-medium transition-colors group-hover:text-primary">
          {item.name}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <span>{item.type}</span>
          {item.productionYear ? (
            <span className="tabular-nums">{item.productionYear}</span>
          ) : null}
          {hasRating ? (
            <span className="inline-flex items-center gap-0.5 tabular-nums text-amber-400">
              <Star className="h-3 w-3 fill-amber-400" />
              {item.communityRating?.toFixed(1)}
            </span>
          ) : null}
          {item.genres && item.genres.length > 0 ? (
            <span className="hidden truncate md:inline">
              {item.genres.slice(0, 2).join(", ")}
            </span>
          ) : null}
        </p>
      </div>
    </Link>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-dashed border-white/10 py-10 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function SummaryStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 truncate text-sm font-semibold tabular-nums">
        {value}
      </p>
    </div>
  );
}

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
  const isCraved = tone === "craved";

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-[10px] uppercase tracking-wide text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "h-1.5 w-3 rounded-full",
              isCraved ? "bg-emerald-400" : "bg-amber-400",
            )}
          />
          {isCraved ? "Audience pull" : "Oversupply"}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-3 rounded-full bg-white/30" />
          Share of library
        </span>
      </div>
      {genres.map((entry) => {
        const points = Math.round(Math.abs(entry.netScore) * 100);
        const libraryShare = Math.round(entry.catalogShare * 100);
        return (
          <div key={entry.genre} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="truncate font-medium">{entry.genre}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                <span
                  className={cn(
                    "font-semibold",
                    isCraved ? "text-emerald-300" : "text-amber-300",
                  )}
                >
                  {isCraved ? "+" : "−"}
                  {points} pts
                </span>
                {" · "}
                {libraryShare}% of library
              </span>
            </div>
            <div className="space-y-1">
              <Meter
                percent={Math.max(
                  6,
                  (Math.abs(entry.netScore) / maxAbsScore) * 100,
                )}
                barClassName={isCraved ? "bg-emerald-400" : "bg-amber-400"}
                className="h-2"
              />
              <Meter
                percent={Math.max(2, libraryShare)}
                barClassName="bg-white/30"
                className="h-1 bg-white/5"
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
    <div className="flex flex-col gap-1.5">
      {items.map(({ item, isWatched }) => (
        <Link
          key={item.id}
          href={`/servers/${server.id}/library/${item.id}`}
          className="group flex items-center gap-3 rounded-md border border-white/10 bg-background/50 p-1.5 pr-2.5 transition-colors hover:border-primary/40 hover:bg-white/5"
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
          <span
            className={cn(
              "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium",
              isWatched
                ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                : "border-white/10 text-muted-foreground",
            )}
          >
            {isWatched ? "Watched" : "Unwatched"}
          </span>
        </Link>
      ))}
    </div>
  );
}

function GapPanel({
  tone,
  title,
  description,
  genres,
  items,
  server,
}: {
  tone: "craved" | "oversupplied";
  title: string;
  description: string;
  genres: GenreGapEntry[];
  items: AudienceGapItem[];
  server: ServerPublic;
}) {
  const isCraved = tone === "craved";
  const Icon = isCraved ? ArrowUpRight : ArrowDownRight;

  return (
    <div
      className={cn(
        "space-y-4 rounded-lg border p-4",
        isCraved
          ? "border-emerald-500/20 bg-emerald-500/[0.03]"
          : "border-amber-500/20 bg-amber-500/[0.03]",
      )}
    >
      <div>
        <h3
          className={cn(
            "flex items-center gap-1.5 text-sm font-semibold",
            isCraved ? "text-emerald-300" : "text-amber-300",
          )}
        >
          <Icon className="h-4 w-4" />
          {title}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      </div>
      <GenreGapList genres={genres} tone={tone} />
      <div className="border-t border-white/5 pt-3">
        <p className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
          Representative titles
        </p>
        <GapItemList items={items} server={server} />
      </div>
    </div>
  );
}

function TabCount({ count }: { count: number }) {
  return (
    <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums">
      {count}
    </span>
  );
}

function findLargest(entries: DeadWeightItem[]): DeadWeightItem | null {
  let largest: DeadWeightItem | null = null;
  for (const entry of entries) {
    if ((entry.sizeBytes ?? 0) > (largest?.sizeBytes ?? 0)) {
      largest = entry;
    }
  }
  return largest;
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

  const hasStorageData = data.totalDeadWeightBytes > 0;
  const largestDeadWeight = findLargest(data.deadWeight);
  const maxDeadWeightBytes = largestDeadWeight?.sizeBytes ?? 0;
  // Flag only the heaviest slice so the highlight stays meaningful.
  const heavyThresholdBytes = maxDeadWeightBytes * 0.6;
  const avgDeadWeightMatch =
    data.deadWeight.length > 0
      ? Math.round(
          data.deadWeight.reduce(
            (sum, entry) => sum + formatTasteMatchPercent(entry.maxSimilarity),
            0,
          ) / data.deadWeight.length,
        )
      : null;
  const tabContentClassName = cn(
    "transition-opacity",
    isLoading && "opacity-60",
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Users}
          label="Active Taste Profiles"
          tone="blue"
          hint="Users powering audience signals"
        >
          <p className="text-3xl font-bold tabular-nums">
            {data.activeUserCount.toLocaleString()}
          </p>
        </KpiCard>

        <KpiCard
          icon={EyeOff}
          label="Unwatched Catalog"
          tone="purple"
          hint={`${unwatchedShare}% of ${data.embeddedCatalogCount.toLocaleString()} embedded titles`}
          footer={
            <Meter percent={unwatchedShare} barClassName="bg-purple-400" />
          }
        >
          <p className="text-3xl font-bold tabular-nums">
            {data.unwatchedEmbeddedCount.toLocaleString()}
          </p>
        </KpiCard>

        <KpiCard
          icon={Scale}
          label="Library ↔ Audience Alignment"
          tone="emerald"
          hint="Collective taste vs. catalog centroid"
          footer={<AlignmentScale percent={alignmentPct} />}
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-3xl font-bold tabular-nums">
              {alignmentPct !== null ? `${alignmentPct}%` : "N/A"}
            </p>
            <Badge
              variant="outline"
              className={alignmentSummary.badgeClassName}
            >
              {alignmentSummary.label}
            </Badge>
          </div>
        </KpiCard>

        <KpiCard
          icon={HardDrive}
          label="Dead-Weight Footprint"
          tone="amber"
          hint={
            hasStorageData
              ? `Across top ${data.deadWeight.length} lowest-match unwatched titles`
              : "Lowest-match unwatched candidates"
          }
        >
          <p className="text-3xl font-bold tabular-nums">
            {hasStorageData
              ? formatStorageBytes(data.totalDeadWeightBytes)
              : data.deadWeight.length.toLocaleString()}
          </p>
        </KpiCard>
      </div>

      <Tabs defaultValue="hidden-gems" className="w-full space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <TabsList className="h-auto w-full justify-start overflow-x-auto lg:w-auto">
            <TabsTrigger value="hidden-gems" className="gap-1.5">
              <Gem className="h-3.5 w-3.5" />
              Hidden Gems
              <TabCount count={data.hiddenGems.length} />
            </TabsTrigger>
            <TabsTrigger value="dead-weight" className="gap-1.5">
              <Trash2 className="h-3.5 w-3.5" />
              Dead Weight
              <TabCount count={data.deadWeight.length} />
            </TabsTrigger>
            <TabsTrigger value="audience-gap" className="gap-1.5">
              <Scale className="h-3.5 w-3.5" />
              Library vs. Audience
            </TabsTrigger>
          </TabsList>

          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to plain toggle buttons */}
          <div
            role="group"
            aria-label="Filter by title type"
            className="inline-flex self-start rounded-lg border border-white/10 bg-background/40 p-0.5"
          >
            {TYPE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={itemType === option.value}
                disabled={isLoading}
                onClick={() =>
                  updateQueryParams({
                    type: option.value === "all" ? null : option.value,
                  })
                }
                className={cn(
                  "h-7 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                  itemType === option.value
                    ? "bg-white/10 text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <TabsContent value="hidden-gems" className={tabContentClassName}>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Gem className="h-5 w-5 text-emerald-400" />
                Hidden Gems Nobody Has Touched
              </CardTitle>
              <CardDescription className="max-w-3xl">
                Unwatched titles with the strongest collective appeal across
                your server&apos;s active taste profiles — ideal candidates to
                highlight or add to a promoted watchlist.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.hiddenGems.length === 0 ? (
                <EmptyState>
                  No unwatched hidden gems found for the current filter.
                </EmptyState>
              ) : (
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow className="hover:bg-transparent">
                        <TableHead>Title</TableHead>
                        <TableHead className="hidden w-44 md:table-cell">
                          Interested Viewers
                        </TableHead>
                        <TableHead className="w-[1%] whitespace-nowrap text-right">
                          Avg Match
                        </TableHead>
                        <TableHead className="hidden w-[1%] whitespace-nowrap text-right lg:table-cell">
                          Strongest Fan
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.hiddenGems.map((gem, index) => {
                        const interestedShare =
                          gem.accessibleUserCount > 0
                            ? (gem.interestedUserCount /
                                gem.accessibleUserCount) *
                              100
                            : 0;
                        return (
                          <TableRow key={gem.item.id}>
                            <TableCell className="py-2.5">
                              <TitleCell
                                item={gem.item}
                                rank={index + 1}
                                server={server}
                              />
                            </TableCell>
                            <TableCell className="hidden py-2.5 md:table-cell">
                              <div className="flex items-center gap-1.5 text-xs">
                                <Users className="h-3 w-3 text-muted-foreground" />
                                <span className="font-semibold tabular-nums">
                                  {gem.interestedUserCount}
                                </span>
                                <span className="tabular-nums text-muted-foreground">
                                  of {gem.accessibleUserCount}
                                </span>
                              </div>
                              <Meter
                                percent={interestedShare}
                                barClassName="bg-emerald-400"
                                className="mt-1.5"
                              />
                            </TableCell>
                            <TableCell className="py-2.5 text-right">
                              <span
                                className={cn(
                                  "text-base font-semibold tabular-nums",
                                  getTasteSimilarityColor(
                                    scaleTasteSimilarity(gem.avgSimilarity),
                                  ),
                                )}
                              >
                                {formatTasteMatchPercent(gem.avgSimilarity)}%
                              </span>
                              <p className="whitespace-nowrap text-[10px] text-muted-foreground md:hidden">
                                {gem.interestedUserCount} of{" "}
                                {gem.accessibleUserCount} viewers
                              </p>
                            </TableCell>
                            <TableCell className="hidden py-2.5 text-right lg:table-cell">
                              {gem.topUserName ? (
                                <div className="flex flex-col items-end">
                                  <span className="whitespace-nowrap text-sm font-medium">
                                    {gem.topUserName}
                                  </span>
                                  <span
                                    className={cn(
                                      "whitespace-nowrap text-xs tabular-nums",
                                      getTasteSimilarityColor(
                                        scaleTasteSimilarity(
                                          gem.bestSimilarity,
                                        ),
                                      ),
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

        <TabsContent value="dead-weight" className={tabContentClassName}>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Trash2 className="h-5 w-5 text-amber-400" />
                Catalog Dead Weight
              </CardTitle>
              <CardDescription className="max-w-3xl">
                Cleanup candidates: unwatched titles whose highest similarity
                across every active user on the server is lowest — nobody&apos;s
                taste profile points toward them.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.deadWeight.length === 0 ? (
                <EmptyState>
                  No unwatched dead-weight candidates found.
                </EmptyState>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4 rounded-lg border border-amber-500/20 bg-amber-500/[0.04] p-4 lg:grid-cols-4">
                    <div className="col-span-2 flex items-center gap-3 lg:col-span-1">
                      <div className="rounded-md bg-amber-500/15 p-2 text-amber-300">
                        <HardDrive className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          Storage listed
                        </p>
                        <p className="text-xl font-bold tabular-nums text-amber-200">
                          {hasStorageData
                            ? formatStorageBytes(data.totalDeadWeightBytes)
                            : "Unknown"}
                        </p>
                      </div>
                    </div>
                    <SummaryStat
                      label="Candidates"
                      value={data.deadWeight.length}
                    />
                    <SummaryStat
                      label="Largest title"
                      value={
                        largestDeadWeight
                          ? `${formatStorageBytes(largestDeadWeight.sizeBytes)} · ${largestDeadWeight.item.name}`
                          : "—"
                      }
                    />
                    <SummaryStat
                      label="Avg best match"
                      value={
                        avgDeadWeightMatch !== null
                          ? `${avgDeadWeightMatch}%`
                          : "—"
                      }
                    />
                  </div>

                  <div className="rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead>Title</TableHead>
                          <TableHead className="w-[1%] whitespace-nowrap text-right">
                            Best Match
                          </TableHead>
                          <TableHead className="hidden w-[1%] whitespace-nowrap text-right md:table-cell">
                            Added
                          </TableHead>
                          <TableHead className="w-24 text-right sm:w-40">
                            Size
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {data.deadWeight.map((entry, index) => {
                          const sizeBytes = entry.sizeBytes ?? 0;
                          const isHeavy =
                            sizeBytes > 0 && sizeBytes >= heavyThresholdBytes;
                          return (
                            <TableRow key={entry.item.id}>
                              <TableCell className="py-2.5">
                                <TitleCell
                                  item={entry.item}
                                  rank={index + 1}
                                  server={server}
                                />
                              </TableCell>
                              <TableCell className="py-2.5 text-right">
                                <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                                  {formatTasteMatchPercent(entry.maxSimilarity)}
                                  %
                                </span>
                                {entry.bestUserName && (
                                  <p className="whitespace-nowrap text-[11px] text-muted-foreground/80">
                                    {entry.bestUserName}
                                  </p>
                                )}
                              </TableCell>
                              <TableCell className="hidden whitespace-nowrap py-2.5 text-right text-xs text-muted-foreground md:table-cell">
                                {entry.dateCreated ? (
                                  <FormattedDate
                                    date={entry.dateCreated}
                                    format="date"
                                  />
                                ) : (
                                  "—"
                                )}
                              </TableCell>
                              <TableCell className="py-2.5 text-right">
                                <span
                                  className={cn(
                                    "whitespace-nowrap font-mono text-xs tabular-nums",
                                    isHeavy
                                      ? "font-semibold text-amber-300"
                                      : "text-foreground/90",
                                  )}
                                >
                                  {formatStorageBytes(entry.sizeBytes)}
                                </span>
                                {maxDeadWeightBytes > 0 && (
                                  <Meter
                                    percent={
                                      (sizeBytes / maxDeadWeightBytes) * 100
                                    }
                                    barClassName={
                                      isHeavy ? "bg-amber-400" : "bg-white/35"
                                    }
                                    className="mt-1.5 hidden h-1 sm:block"
                                  />
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="audience-gap" className={tabContentClassName}>
          <Card>
            <CardHeader className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-1.5">
                <CardTitle className="flex items-center gap-2">
                  <Scale className="h-5 w-5 text-blue-400" />
                  Library vs. Audience Gap
                </CardTitle>
                <CardDescription className="max-w-2xl">
                  {alignmentSummary.description}
                </CardDescription>
              </div>
              <div className="w-full shrink-0 rounded-lg border border-white/10 bg-background/50 p-3 lg:w-72">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Alignment
                  </span>
                  <span className="text-sm font-semibold tabular-nums">
                    {alignmentPct !== null ? `${alignmentPct}%` : "N/A"}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                      {alignmentSummary.label}
                    </span>
                  </span>
                </div>
                <AlignmentScale percent={alignmentPct} />
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 lg:grid-cols-2">
                <GapPanel
                  tone="craved"
                  title="Audience Craves More Of"
                  description="Directions where active users pull strongest away from your library's average catalog."
                  genres={data.audienceGap.cravedGenres}
                  items={data.audienceGap.cravedItems}
                  server={server}
                />
                <GapPanel
                  tone="oversupplied"
                  title="Overrepresented in Library"
                  description="Corners of your catalog that are heavily stocked relative to what active viewers actually gravitate toward."
                  genres={data.audienceGap.oversuppliedGenres}
                  items={data.audienceGap.oversuppliedItems}
                  server={server}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
