"use client";

import { Activity, Compass, Copy } from "lucide-react";
import type React from "react";
import { toast } from "sonner";
import { TasteSpectrum } from "@/components/TasteSpectrum";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { UserTasteInsights } from "@/lib/db/taste-badges";
import {
  ECLECTICISM_SPECTRUM,
  getEclecticismBadge,
  getTasteDriftBadge,
  TASTE_DRIFT_SPECTRUM,
} from "@/lib/taste-badges";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";

interface UserBadgesProps {
  user: User;
  tasteInsights?: UserTasteInsights | null;
}

function TooltipHeading({
  eyebrow,
  title,
  value,
}: {
  eyebrow: string;
  title: string;
  value: string;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
          {eyebrow}
        </p>
        <p className="text-sm font-semibold">{title}</p>
      </div>
      <p className="text-lg font-bold leading-none tabular-nums">{value}</p>
    </div>
  );
}

const UserBadges: React.FC<UserBadgesProps> = ({ user, tasteInsights }) => {
  const eclecticismBadge = getEclecticismBadge(
    tasteInsights?.eclecticism?.score,
  );
  const driftBadge = getTasteDriftBadge(tasteInsights?.drift?.score);

  const copyUserId = () => {
    navigator.clipboard
      .writeText(user.id || "")
      .then(() => {
        toast.success("Jellyfin ID copied to clipboard");
      })
      .catch(() => {
        toast.error("Could not copy the Jellyfin ID");
      });
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={copyUserId}
          title="Copy Jellyfin ID"
          className="group inline-flex max-w-[90vw] items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground transition-colors hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="truncate">Jellyfin ID: {user.id}</span>
          <Copy className="h-3 w-3 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
        </button>

        {eclecticismBadge && tasteInsights?.eclecticism && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                tabIndex={0}
                className={cn(
                  "cursor-default gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  eclecticismBadge.badgeClassName,
                )}
              >
                <Compass className="h-3 w-3" />
                {eclecticismBadge.label}
                <span className="font-normal tabular-nums opacity-75">
                  {eclecticismBadge.scorePercent}%
                </span>
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="w-72 space-y-3 p-3">
              <TooltipHeading
                eyebrow="Taste eclecticism"
                title={eclecticismBadge.label}
                value={`${eclecticismBadge.scorePercent}%`}
              />
              <TasteSpectrum
                spectrum={ECLECTICISM_SPECTRUM}
                score={tasteInsights.eclecticism.score}
                activeTier={eclecticismBadge.tier}
                ariaLabel={`Taste eclecticism ${eclecticismBadge.scorePercent}%`}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                {eclecticismBadge.description} Measured across{" "}
                {tasteInsights.eclecticism.itemCount.toLocaleString()} watched
                titles.
              </p>
            </TooltipContent>
          </Tooltip>
        )}

        {driftBadge && tasteInsights?.drift && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                tabIndex={0}
                className={cn(
                  "cursor-default gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  driftBadge.badgeClassName,
                )}
              >
                <Activity className="h-3 w-3" />
                {driftBadge.label}
                <span className="font-normal tabular-nums opacity-75">
                  {driftBadge.driftPercent}%
                </span>
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="w-72 space-y-3 p-3">
              <TooltipHeading
                eyebrow={`Last ${tasteInsights.drift.windowDays} days`}
                title={driftBadge.label}
                value={`${driftBadge.driftPercent}%`}
              />
              <TasteSpectrum
                spectrum={TASTE_DRIFT_SPECTRUM}
                score={tasteInsights.drift.score}
                activeTier={driftBadge.tier}
                ariaLabel={`Taste drift ${driftBadge.driftPercent}%`}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                {driftBadge.description}
              </p>
              {tasteInsights.drift.pullingTowardGenres.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 border-t border-white/10 pt-2">
                  <span className="mr-0.5 text-[11px] text-muted-foreground">
                    Pulling toward
                  </span>
                  {tasteInsights.drift.pullingTowardGenres.map((genre) => (
                    <span
                      key={genre}
                      className="rounded-full bg-white/10 px-1.5 py-0.5 text-[11px]"
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </TooltipProvider>
  );
};

export default UserBadges;
