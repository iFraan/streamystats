import { Activity, ArrowUpRight, Compass, Sparkles } from "lucide-react";
import Link from "next/link";
import { Poster } from "@/app/(app)/servers/[id]/(auth)/dashboard/Poster";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { UserTasteInsights } from "@/lib/db/taste-badges";
import { getEclecticismBadge, getTasteDriftBadge } from "@/lib/taste-badges";
import {
  formatTasteMatchPercent,
  getTasteSimilarityColor,
  scaleTasteSimilarity,
} from "@/lib/taste-similarity";
import type { ServerPublic } from "@/lib/types";
import { cn } from "@/lib/utils";

interface UserTasteInsightsCardProps {
  insights: UserTasteInsights;
  server: ServerPublic;
}

export function UserTasteInsightsCard({
  insights,
  server,
}: UserTasteInsightsCardProps) {
  const eclecticismBadge = getEclecticismBadge(insights.eclecticism?.score);
  const driftBadge = getTasteDriftBadge(insights.drift?.score);

  if (!eclecticismBadge && !driftBadge) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {eclecticismBadge && insights.eclecticism && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Compass className="h-4 w-4 text-primary" />
                Taste Eclecticism
              </CardTitle>
              <Badge
                variant="outline"
                className={eclecticismBadge.badgeClassName}
              >
                {eclecticismBadge.label} · {eclecticismBadge.scorePercent}%
              </Badge>
            </div>
            <CardDescription>{eclecticismBadge.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-gradient-to-r from-purple-500/40 via-emerald-500/40 to-amber-500/40">
                <div
                  className="absolute top-0 bottom-0 w-1.5 -translate-x-1/2 rounded-full bg-white shadow"
                  style={{
                    left: `${Math.max(3, Math.min(97, eclecticismBadge.scorePercent))}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>Specialist</span>
                <span>Curated</span>
                <span>Explorer</span>
                <span>Omnivore</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Unbiased spread across{" "}
              <span className="font-medium text-foreground">
                {insights.eclecticism.itemCount}
              </span>{" "}
              embedded titles watched.
            </p>
          </CardContent>
        </Card>
      )}

      {driftBadge && insights.drift && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-primary" />
                Current Mood vs. All-Time Taste
              </CardTitle>
              <Badge variant="outline" className={driftBadge.badgeClassName}>
                {driftBadge.label} · {driftBadge.driftPercent}%
              </Badge>
            </div>
            <CardDescription>
              Last {insights.drift.windowDays} days (
              {insights.drift.recentItemCount} titles) compared against all-time
              profile.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {insights.drift.pullingTowardGenres.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground">
                  Pulling toward:
                </span>
                {insights.drift.pullingTowardGenres.map((genre) => (
                  <Badge key={genre} variant="secondary" className="text-xs">
                    {genre}
                  </Badge>
                ))}
              </div>
            )}

            {insights.drift.recentDrivers.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground">
                  Driven by:
                </span>
                {insights.drift.recentDrivers.map((item) => (
                  <Link
                    key={item.id}
                    href={`/servers/${server.id}/library/${item.id}`}
                    className="inline-flex items-center gap-1 rounded-md border bg-background/60 px-2 py-0.5 text-xs transition-colors hover:border-primary/50 hover:text-primary"
                  >
                    {item.name}
                    <ArrowUpRight className="h-3 w-3 opacity-60" />
                  </Link>
                ))}
              </div>
            )}

            {insights.drift.pullRecommendations.length > 0 && (
              <div className="space-y-2 pt-1">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  Lean into this mood
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {insights.drift.pullRecommendations.map(
                    ({ item, similarity }) => (
                      <Link
                        key={item.id}
                        href={`/servers/${server.id}/library/${item.id}`}
                        className="group flex items-center gap-2.5 rounded-md border bg-background/50 p-1.5 transition-colors hover:border-primary/50"
                      >
                        <Poster
                          item={item}
                          server={server}
                          width={64}
                          height={96}
                          className="h-11 w-7 shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium group-hover:text-primary">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {item.productionYear ?? item.type}
                          </p>
                        </div>
                        <span
                          className={cn(
                            "shrink-0 text-xs font-semibold",
                            getTasteSimilarityColor(
                              scaleTasteSimilarity(similarity),
                            ),
                          )}
                        >
                          {formatTasteMatchPercent(similarity)}%
                        </span>
                      </Link>
                    ),
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
