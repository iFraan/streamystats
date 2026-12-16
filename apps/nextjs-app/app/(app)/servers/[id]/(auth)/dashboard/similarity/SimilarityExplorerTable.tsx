"use client";

import {
  ArrowDown,
  ArrowUp,
  Compass,
  Dices,
  Eye,
  EyeOff,
  Layers,
  type LucideIcon,
  ShieldCheck,
  Star,
  Telescope,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useDebounce } from "use-debounce";
import { Poster } from "@/app/(app)/servers/[id]/(auth)/dashboard/Poster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useQueryParams } from "@/hooks/useQueryParams";
import type { SimilarityExplorerResponse } from "@/lib/db/similarity-explorer";
import { formatTasteMatchPercent } from "@/lib/taste-similarity";
import type { ServerPublic, User } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  COMFORT_ZONE_PRESETS,
  COMFORT_ZONES,
  type ComfortZoneId,
  type ComfortZonePreset,
  type ComfortZonePresetId,
  detectComfortZonePreset,
  getComfortZoneForMatch,
  getComfortZonesInRange,
  getSimilarityExplorerBadge,
} from "./similarity-explorer";

const ZONE_TONES: Record<
  ComfortZoneId,
  { band: string; text: string; dot: string }
> = {
  wildcard: {
    band: "bg-amber-400",
    text: "text-amber-300",
    dot: "bg-amber-400",
  },
  stretch: { band: "bg-blue-400", text: "text-blue-300", dot: "bg-blue-400" },
  safe: {
    band: "bg-emerald-400",
    text: "text-emerald-300",
    dot: "bg-emerald-400",
  },
};

const PRESET_STYLES: Record<
  Exclude<ComfortZonePresetId, "custom">,
  { icon: LucideIcon; active: string }
> = {
  all: {
    icon: Layers,
    active: "border-white/25 bg-white/10 text-foreground",
  },
  safe: {
    icon: ShieldCheck,
    active: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
  },
  stretch: {
    icon: Telescope,
    active: "border-blue-400/40 bg-blue-500/15 text-blue-200",
  },
  wildcard: {
    icon: Dices,
    active: "border-amber-400/40 bg-amber-500/15 text-amber-200",
  },
};

interface SimilarityExplorerTableProps {
  data: SimilarityExplorerResponse;
  minMatch: number;
  maxMatch: number;
  minRating: number | null;
  selectedUserId: string;
  server: ServerPublic;
  showUserFilter: boolean;
  users: User[];
}

export function SimilarityExplorerTable({
  data,
  minMatch,
  maxMatch,
  minRating,
  selectedUserId,
  server,
  showUserFilter,
  users,
}: SimilarityExplorerTableProps) {
  const searchParams = useSearchParams();
  const { updateQueryParams, isLoading } = useQueryParams();
  const currentPage = Number.parseInt(searchParams.get("page") ?? "1", 10);
  const currentSearch = searchParams.get("search") ?? "";
  const currentSortOrder = searchParams.get("sort_order") ?? "desc";
  const [searchInput, setSearchInput] = useState(currentSearch);
  const [debouncedSearch] = useDebounce(searchInput, 500);
  const [matchRange, setMatchRange] = useState<[number, number]>([
    minMatch,
    maxMatch,
  ]);

  useEffect(() => {
    setMatchRange([minMatch, maxMatch]);
  }, [minMatch, maxMatch]);

  useEffect(() => {
    if (debouncedSearch !== currentSearch) {
      updateQueryParams({
        search: debouncedSearch || null,
        page: null,
      });
    }
  }, [currentSearch, debouncedSearch, updateQueryParams]);

  const updateFilter = (key: string, value: string) => {
    updateQueryParams({
      [key]: value === "all" ? null : value,
      page: null,
    });
  };

  const commitMatchRange = (range: number[]) => {
    const nextMin = Math.max(0, Math.min(100, range[0] ?? 0));
    const nextMax = Math.max(nextMin, Math.min(100, range[1] ?? 100));
    updateQueryParams({
      min_match: nextMin > 0 ? String(nextMin) : null,
      max_match: nextMax < 100 ? String(nextMax) : null,
      page: null,
    });
  };

  const applyPreset = (preset: ComfortZonePreset) => {
    setMatchRange([preset.minMatch, preset.maxMatch]);
    updateQueryParams({
      min_match: preset.minMatch > 0 ? String(preset.minMatch) : null,
      max_match: preset.maxMatch < 100 ? String(preset.maxMatch) : null,
      min_rating: preset.minRating !== null ? String(preset.minRating) : null,
      page: null,
    });
  };

  const toggleSimilaritySort = () => {
    updateQueryParams({
      sort_order: currentSortOrder === "desc" ? "asc" : "desc",
      page: null,
    });
  };

  const activePreset = detectComfortZonePreset({
    minMatch: matchRange[0],
    maxMatch: matchRange[1],
    minRating,
  });

  const activePresetMeta = COMFORT_ZONE_PRESETS.find(
    (preset) => preset.id === activePreset,
  );

  const zonesInRange = getComfortZonesInRange({
    minMatch: matchRange[0],
    maxMatch: matchRange[1],
  });
  const zoneSummary = zonesInRange.map((zone) => zone.label).join(" → ");
  const SortIcon = currentSortOrder === "desc" ? ArrowDown : ArrowUp;

  const pageStart =
    data.totalItems === 0 ? 0 : (data.page - 1) * data.perPage + 1;
  const pageEnd = (data.page - 1) * data.perPage + data.data.length;

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <Input
          placeholder="Search items..."
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          className="lg:mr-auto lg:max-w-sm"
        />
        <Select
          value={searchParams.get("watched") ?? "all"}
          onValueChange={(value) => updateFilter("watched", value)}
          disabled={isLoading}
        >
          <SelectTrigger className="w-full lg:w-[160px]">
            <SelectValue placeholder="Watched state" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">All items</SelectItem>
              <SelectItem value="watched">Watched</SelectItem>
              <SelectItem value="unwatched">Unwatched</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select
          value={searchParams.get("type") ?? "all"}
          onValueChange={(value) => updateFilter("type", value)}
          disabled={isLoading}
        >
          <SelectTrigger className="w-full lg:w-[160px]">
            <SelectValue placeholder="Item type" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">Movies and series</SelectItem>
              <SelectItem value="Movie">Movies</SelectItem>
              <SelectItem value="Series">Series</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        {showUserFilter ? (
          <Select
            value={selectedUserId}
            onValueChange={(value) => updateFilter("userId", value)}
            disabled={isLoading}
          >
            <SelectTrigger className="w-full lg:w-[200px]">
              <SelectValue placeholder="Taste profile" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {users.map((user) => (
                  <SelectItem key={user.id} value={user.id}>
                    {user.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        ) : null}
      </div>

      <div className="rounded-lg border bg-gradient-to-r from-amber-500/[0.04] via-blue-500/[0.04] to-emerald-500/[0.04] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Compass className="h-4 w-4 text-blue-400" />
              Comfort Zone
            </span>
            <span className="rounded-full border border-white/10 bg-background/60 px-2 py-0.5 font-mono text-xs tabular-nums">
              {matchRange[0]}% – {matchRange[1]}%
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {zoneSummary}
            </span>
          </div>
          {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add form semantics to plain toggle buttons */}
          <div
            role="group"
            aria-label="Comfort zone presets"
            className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap"
          >
            {COMFORT_ZONE_PRESETS.map((preset) => {
              const style = PRESET_STYLES[preset.id];
              const PresetIcon = style.icon;
              const isActive = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => applyPreset(preset)}
                  disabled={isLoading}
                  title={preset.description}
                  className={cn(
                    "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60",
                    isActive
                      ? style.active
                      : "border-white/10 bg-background/40 text-muted-foreground hover:border-white/20 hover:text-foreground",
                  )}
                >
                  <PresetIcon className="h-3.5 w-3.5" />
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-start">
          <div className="min-w-0 flex-1">
            <div className="relative flex h-5 items-center">
              {/* Inset by half a thumb so band edges line up with thumb centres. */}
              <div className="pointer-events-none absolute inset-x-2.5 h-2">
                <div className="flex h-full gap-px overflow-hidden rounded-full opacity-25">
                  {COMFORT_ZONES.map((zone) => (
                    <div
                      key={zone.id}
                      className={ZONE_TONES[zone.id].band}
                      style={{ width: `${zone.maxMatch - zone.minMatch}%` }}
                    />
                  ))}
                </div>
                <div
                  className="absolute inset-0 flex gap-px overflow-hidden rounded-full"
                  style={{
                    clipPath: `inset(0 ${100 - matchRange[1]}% 0 ${matchRange[0]}%)`,
                  }}
                >
                  {COMFORT_ZONES.map((zone) => (
                    <div
                      key={zone.id}
                      className={ZONE_TONES[zone.id].band}
                      style={{ width: `${zone.maxMatch - zone.minMatch}%` }}
                    />
                  ))}
                </div>
              </div>
              <Slider
                min={0}
                max={100}
                step={1}
                value={matchRange}
                onValueChange={(value) => {
                  if (value.length >= 2) {
                    setMatchRange([value[0], value[1]]);
                  }
                }}
                onValueCommit={commitMatchRange}
                disabled={isLoading}
                trackClassName="bg-transparent"
                rangeClassName="bg-transparent"
                thumbClassName="border-white bg-zinc-950"
                thumbLabels={["Minimum match", "Maximum match"]}
              />
            </div>
            <div className="mx-2.5 mt-1.5 flex gap-px">
              {COMFORT_ZONES.map((zone) => {
                const isInRange = zonesInRange.some(
                  (candidate) => candidate.id === zone.id,
                );
                return (
                  <div
                    key={zone.id}
                    className={cn(
                      "min-w-0 border-l border-white/10 pl-1.5 transition-opacity first:border-l-0 first:pl-0",
                      !isInRange && "opacity-45",
                    )}
                    style={{ width: `${zone.maxMatch - zone.minMatch}%` }}
                    title={zone.hint}
                  >
                    <p
                      className={cn(
                        "truncate text-[11px] font-medium",
                        ZONE_TONES[zone.id].text,
                      )}
                    >
                      {zone.label}
                    </p>
                    <p className="truncate text-[10px] tabular-nums text-muted-foreground">
                      {zone.minMatch}–{zone.maxMatch}%
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <Select
            value={minRating !== null ? String(minRating) : "all"}
            onValueChange={(value) => updateFilter("min_rating", value)}
            disabled={isLoading}
          >
            <SelectTrigger
              className="w-full md:w-[168px]"
              aria-label="Minimum community rating"
            >
              <span className="flex items-center gap-2">
                <Star
                  className={cn(
                    "h-3.5 w-3.5",
                    minRating !== null
                      ? "fill-amber-400 text-amber-400"
                      : "text-muted-foreground",
                  )}
                />
                <SelectValue placeholder="Min rating" />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">Any rating</SelectItem>
                <SelectItem value="6">Rated 6.0+</SelectItem>
                <SelectItem value="7">Rated 7.0+</SelectItem>
                <SelectItem value="7.5">Rated 7.5+</SelectItem>
                <SelectItem value="8">Rated 8.0+</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <p className="mt-3 border-t border-white/5 pt-2.5 text-xs text-muted-foreground">
          {activePresetMeta?.description ??
            `Custom range across ${zoneSummary}`}
          {minRating !== null ? ` · rated ${minRating.toFixed(1)}+` : ""}
          {" · "}
          <span className="tabular-nums text-foreground/80">
            {data.totalItems.toLocaleString()}
          </span>{" "}
          {data.totalItems === 1 ? "title" : "titles"}
        </p>
      </div>

      <div
        className={cn(
          "rounded-md border transition-opacity",
          isLoading && "opacity-60",
        )}
        aria-busy={isLoading}
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Title</TableHead>
              <TableHead className="w-[1%] whitespace-nowrap text-right">
                <Button
                  variant="ghost"
                  size="sm"
                  className="-mr-3 h-8"
                  onClick={toggleSimilaritySort}
                  aria-label={`Sort by match, currently ${currentSortOrder === "desc" ? "highest" : "lowest"} first`}
                >
                  Match
                  <SortIcon data-icon="inline-end" className="h-3.5 w-3.5" />
                </Button>
              </TableHead>
              <TableHead className="hidden w-[1%] whitespace-nowrap text-right sm:table-cell">
                Status
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.data.length > 0 ? (
              data.data.map((row) => {
                const similarityBadge = getSimilarityExplorerBadge(
                  row.similarity,
                );
                const matchPercent = formatTasteMatchPercent(row.similarity);
                const zone = getComfortZoneForMatch(matchPercent);
                const zoneTone = ZONE_TONES[zone.id];
                const hasRating =
                  row.item.communityRating !== null &&
                  row.item.communityRating > 0;

                return (
                  <TableRow key={row.item.id}>
                    <TableCell className="py-2.5">
                      <Link
                        href={`/servers/${server.id}/library/${row.item.id}`}
                        className="group flex min-w-0 items-center gap-3 sm:gap-4"
                      >
                        <Poster
                          item={row.item}
                          server={server}
                          className="shrink-0 shadow-md shadow-black/40"
                        />
                        <div className="min-w-0">
                          <p className="truncate font-medium transition-colors group-hover:text-primary">
                            {row.item.name}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            <span>{row.item.type}</span>
                            {row.item.productionYear ? (
                              <span className="tabular-nums">
                                {row.item.productionYear}
                              </span>
                            ) : null}
                            {hasRating ? (
                              <span className="inline-flex items-center gap-0.5 tabular-nums text-amber-400">
                                <Star className="h-3 w-3 fill-amber-400" />
                                {row.item.communityRating?.toFixed(1)}
                              </span>
                            ) : null}
                            {row.watched ? (
                              <span className="inline-flex items-center gap-1 text-emerald-300 sm:hidden">
                                <Eye className="h-3 w-3" />
                                Watched
                              </span>
                            ) : null}
                          </p>
                        </div>
                      </Link>
                    </TableCell>
                    <TableCell className="py-2.5">
                      <div className="ml-auto flex w-20 flex-col items-end gap-1 sm:w-28">
                        <span
                          className={cn(
                            "text-base font-semibold leading-none tabular-nums",
                            similarityBadge.className,
                          )}
                        >
                          {similarityBadge.label}
                        </span>
                        <span className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                          <span
                            className={cn(
                              "block h-full rounded-full",
                              zoneTone.band,
                            )}
                            style={{ width: `${matchPercent}%` }}
                          />
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              zoneTone.dot,
                            )}
                          />
                          {zone.label}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden py-2.5 text-right sm:table-cell">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium",
                          row.watched
                            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300"
                            : "border-white/10 text-muted-foreground",
                        )}
                      >
                        {row.watched ? (
                          <Eye className="h-3 w-3" />
                        ) : (
                          <EyeOff className="h-3 w-3" />
                        )}
                        {row.watched ? "Watched" : "Unwatched"}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={3} className="h-32 text-center">
                  <p className="text-sm font-medium">
                    No titles in this comfort zone
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Widen the range or relax the rating filter.
                  </p>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm tabular-nums text-muted-foreground">
          {pageStart}–{pageEnd} of {data.totalItems.toLocaleString()} results
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => updateQueryParams({ page: String(currentPage - 1) })}
            disabled={currentPage <= 1 || isLoading}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => updateQueryParams({ page: String(currentPage + 1) })}
            disabled={currentPage >= data.totalPages || isLoading}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
