import { Activity, ArrowUpRight, Compass, Sparkles } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Poster } from "@/app/(app)/servers/[id]/(auth)/dashboard/Poster";
import { TasteSpectrum } from "@/components/TasteSpectrum";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { UserTasteInsights } from "@/lib/db/taste-badges";
import {
  ECLECTICISM_SPECTRUM,
  getEclecticismBadge,
  getTasteDriftBadge,
  TASTE_DRIFT_SPECTRUM,
} from "@/lib/taste-badges";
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

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
      {children}
    </p>
  );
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
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Compass className="h-4 w-4 text-blue-400" />
                Taste Eclecticism
              </CardTitle>
              <Badge
                variant="outline"
                className={eclecticismBadge.badgeClassName}
              >
                {eclecticismBadge.label}
              </Badge>
            </div>
            <CardDescription>
              How widely this profile roams across the library.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-5">
            <div className="flex items-end gap-4">
              <p className="text-4xl font-bold leading-none tabular-nums">
                {eclecticismBadge.scorePercent}
                <span className="text-xl text-muted-foreground">%</span>
              </p>
              <p className="pb-0.5 text-sm leading-snug text-muted-foreground">
                {eclecticismBadge.description}
              </p>
            </div>
            <TasteSpectrum
              spectrum={ECLECTICISM_SPECTRUM}
              score={insights.eclecticism.score}
              activeTier={eclecticismBadge.tier}
              ariaLabel={`Taste eclecticism ${eclecticismBadge.scorePercent}%, ${eclecticismBadge.label}`}
            />
            <p className="mt-auto border-t border-white/5 pt-3 text-xs text-muted-foreground">
              Unbiased spread across{" "}
              <span className="font-medium tabular-nums text-foreground">
                {insights.eclecticism.itemCount.toLocaleString()}
              </span>{" "}
              embedded titles watched.
            </p>
          </CardContent>
        </Card>
      )}

      {driftBadge && insights.drift && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-blue-400" />
                Current Mood vs. All-Time Taste
              </CardTitle>
              <Badge variant="outline" className={driftBadge.badgeClassName}>
                {driftBadge.label}
              </Badge>
            </div>
            <CardDescription>
              Last {insights.drift.windowDays} days (
              {insights.drift.recentItemCount} titles) against the all-time
              profile.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col gap-5">
            <div className="flex items-end gap-4">
              <p className="text-4xl font-bold leading-none tabular-nums">
                {driftBadge.driftPercent}
                <span className="text-xl text-muted-foreground">%</span>
              </p>
              <p className="pb-0.5 text-sm leading-snug text-muted-foreground">
                {driftBadge.description}
              </p>
            </div>
            <TasteSpectrum
              spectrum={TASTE_DRIFT_SPECTRUM}
              score={insights.drift.score}
              activeTier={driftBadge.tier}
              ariaLabel={`Taste drift ${driftBadge.driftPercent}%, ${driftBadge.label}`}
            />

            {(insights.drift.pullingTowardGenres.length > 0 ||
              insights.drift.recentDrivers.length > 0) && (
              <div className="grid gap-4 border-t border-white/5 pt-4 sm:grid-cols-2">
                {insights.drift.pullingTowardGenres.length > 0 && (
                  <div className="space-y-2">
                    <SectionLabel>Pulling toward</SectionLabel>
                    <div className="flex flex-wrap gap-1.5">
                      {insights.drift.pullingTowardGenres.map((genre) => (
                        <Badge
                          key={genre}
                          variant="secondary"
                          className="text-xs font-medium"
                        >
                          {genre}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {insights.drift.recentDrivers.length > 0 && (
                  <div className="min-w-0 space-y-2">
                    <SectionLabel>Driven by</SectionLabel>
                    <div className="flex flex-col gap-1">
                      {insights.drift.recentDrivers.map((item) => (
                        <Link
                          key={item.id}
                          href={`/servers/${server.id}/library/${item.id}`}
                          className="group inline-flex min-w-0 items-center gap-1 text-xs text-foreground/90 transition-colors hover:text-primary"
                        >
                          <span className="truncate">{item.name}</span>
                          <ArrowUpRight className="h-3 w-3 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {insights.drift.pullRecommendations.length > 0 && (
              <div className="space-y-2 border-t border-white/5 pt-4">
                <p className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  <Sparkles className="h-3 w-3 text-blue-400" />
                  Lean into this mood
                </p>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {insights.drift.pullRecommendations.map(
                    ({ item, similarity }) => (
                      <Link
                        key={item.id}
                        href={`/servers/${server.id}/library/${item.id}`}
                        className="group flex items-center gap-2.5 rounded-md border border-white/10 bg-background/50 p-1.5 pr-2.5 transition-colors hover:border-primary/40 hover:bg-white/5"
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
                            "shrink-0 text-xs font-semibold tabular-nums",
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
