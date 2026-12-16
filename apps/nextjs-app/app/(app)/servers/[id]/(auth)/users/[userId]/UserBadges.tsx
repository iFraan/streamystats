"use client";

import { Activity, Compass } from "lucide-react";
import type React from "react";
import { Badge } from "@/components/ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { UserTasteInsights } from "@/lib/db/taste-badges";
import { getEclecticismBadge, getTasteDriftBadge } from "@/lib/taste-badges";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";

interface UserBadgesProps {
  user: User;
  tasteInsights?: UserTasteInsights | null;
}

const UserBadges: React.FC<UserBadgesProps> = ({ user, tasteInsights }) => {
  const eclecticismBadge = getEclecticismBadge(
    tasteInsights?.eclecticism?.score,
  );
  const driftBadge = getTasteDriftBadge(tasteInsights?.drift?.score);

  return (
    <TooltipProvider delayDuration={150}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge
          className="self-start max-w-[90vw] cursor-pointer"
          variant="secondary"
          onClick={() => {
            navigator.clipboard
              .writeText(user.id || "")
              .then(() => {
                alert("Jellyfin ID copied to clipboard!");
              })
              .catch((err) => {
                console.error("Failed to copy: ", err);
              });
          }}
        >
          <p className="truncate">Jellyfin ID: {user.id}</p>
        </Badge>

        {eclecticismBadge && tasteInsights?.eclecticism && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                className={cn(
                  "gap-1.5 cursor-default",
                  eclecticismBadge.badgeClassName,
                )}
              >
                <Compass className="h-3 w-3" />
                {eclecticismBadge.label} · {eclecticismBadge.scorePercent}%
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs space-y-1">
              <p className="font-semibold">
                Taste Eclecticism: {eclecticismBadge.label} (
                {eclecticismBadge.scorePercent}%)
              </p>
              <p className="text-xs text-muted-foreground">
                {eclecticismBadge.description}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Measured across {tasteInsights.eclecticism.itemCount} watched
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
                className={cn(
                  "gap-1.5 cursor-default",
                  driftBadge.badgeClassName,
                )}
              >
                <Activity className="h-3 w-3" />
                {driftBadge.label} · {driftBadge.driftPercent}%
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs space-y-1">
              <p className="font-semibold">
                Last {tasteInsights.drift.windowDays} Days: {driftBadge.label} (
                {driftBadge.driftPercent}% shift)
              </p>
              <p className="text-xs text-muted-foreground">
                {driftBadge.description}
              </p>
              {tasteInsights.drift.pullingTowardGenres.length > 0 && (
                <p className="text-[11px] text-muted-foreground">
                  Pulling toward:{" "}
                  {tasteInsights.drift.pullingTowardGenres.join(", ")}
                </p>
              )}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </TooltipProvider>
  );
};

export default UserBadges;
