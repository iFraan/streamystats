"use client";

import { ArrowUpDown, Compass, Star } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useDebounce } from "use-debounce";
import { Poster } from "@/app/(app)/servers/[id]/(auth)/dashboard/Poster";
import { Badge } from "@/components/ui/badge";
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
import type { ServerPublic, User } from "@/lib/types";
import {
  COMFORT_ZONE_PRESETS,
  type ComfortZonePreset,
  detectComfortZonePreset,
  getSimilarityExplorerBadge,
} from "./similarity-explorer";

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

      {/* Comfort-Zone / Serendipity control bar */}
      <div className="flex flex-col gap-3 rounded-lg border bg-card/50 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">Comfort Zone</span>
            <Badge variant="secondary" className="font-mono text-xs">
              {matchRange[0]}% – {matchRange[1]}%
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {COMFORT_ZONE_PRESETS.map((preset) => (
              <Button
                key={preset.id}
                type="button"
                size="sm"
                variant={activePreset === preset.id ? "default" : "outline"}
                className="h-7 px-2.5 text-xs"
                onClick={() => applyPreset(preset)}
                disabled={isLoading}
                title={preset.description}
              >
                {preset.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1 space-y-1.5">
            <Slider
              aria-label="Comfort zone similarity range"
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
            />
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Wildcard (0%)</span>
              <span className="hidden sm:inline">
                {activePresetMeta?.description ??
                  "Custom similarity range across your catalog"}
              </span>
              <span>Safe Bet (100%)</span>
            </div>
          </div>

          <Select
            value={minRating !== null ? String(minRating) : "all"}
            onValueChange={(value) => updateFilter("min_rating", value)}
            disabled={isLoading}
          >
            <SelectTrigger className="w-full sm:w-[150px]">
              <SelectValue placeholder="Min rating" />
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
      </div>

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              <TableHead className="text-center">
                <Button variant="ghost" onClick={toggleSimilaritySort}>
                  Similarity
                  <ArrowUpDown data-icon="inline-end" />
                </Button>
              </TableHead>
              <TableHead className="text-center">Watched</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.data.length > 0 ? (
              data.data.map((row) => {
                const similarityBadge = getSimilarityExplorerBadge(
                  row.similarity,
                );

                return (
                  <TableRow key={row.item.id}>
                    <TableCell>
                      <Link
                        href={`/servers/${server.id}/library/${row.item.id}`}
                        className="group flex items-center gap-4"
                      >
                        <Poster item={row.item} server={server} />
                        <div>
                          <p className="font-medium transition-colors group-hover:text-primary">
                            {row.item.name}
                          </p>
                          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                            <span>
                              {row.item.type}
                              {row.item.productionYear
                                ? ` · ${row.item.productionYear}`
                                : ""}
                            </span>
                            {row.item.communityRating !== null &&
                            row.item.communityRating > 0 ? (
                              <span className="inline-flex items-center gap-0.5 text-xs text-amber-400">
                                ·
                                <Star className="h-3 w-3 fill-amber-400" />
                                {row.item.communityRating.toFixed(1)}
                              </span>
                            ) : null}
                          </p>
                        </div>
                      </Link>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge
                        variant="outline"
                        className={similarityBadge.className}
                      >
                        {similarityBadge.label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge variant={row.watched ? "secondary" : "outline"}>
                        {row.watched ? "Watched" : "Unwatched"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={3} className="h-24 text-center">
                  No items match the current filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {pageStart} - {pageEnd} of {data.totalItems} results.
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
