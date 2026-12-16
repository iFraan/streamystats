import { Sparkles, TrendingUp } from "lucide-react";
import type { ForYouBadge } from "@/lib/for-you-badge";
import { cn } from "@/lib/utils";

const FILTER_TONES = {
  amber: {
    active:
      "border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/25",
    count: "bg-amber-400/25 text-amber-100",
  },
  purple: {
    active:
      "border-purple-400/50 bg-purple-500/20 text-purple-200 hover:bg-purple-500/25",
    count: "bg-purple-400/25 text-purple-100",
  },
};

export type ForYouFilterTone = keyof typeof FILTER_TONES;

/**
 * Neutral glass pill so the match reads on any poster and never competes with
 * the coloured "New"/episode badge in the opposite corner.
 */
export function ForYouPosterBadge({ badge }: { badge: ForYouBadge }) {
  const Icon = badge.tier === "strong" ? Sparkles : TrendingUp;

  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 shadow-lg ring-1 ring-inset backdrop-blur-md",
        badge.className,
      )}
      title={`${badge.percent}% match with your taste profile`}
    >
      <Icon className={cn("h-3 w-3 shrink-0", badge.accentClassName)} />
      {badge.tier === "strong" ? (
        <>
          <span className="truncate">For You</span>
          <span className={cn("tabular-nums", badge.accentClassName)}>
            {badge.percent}%
          </span>
        </>
      ) : (
        <span className="truncate tabular-nums">{badge.percent}% match</span>
      )}
    </span>
  );
}

export function ForYouFilterToggle({
  active,
  count,
  tone,
  onToggle,
}: {
  active: boolean;
  count: number;
  tone: ForYouFilterTone;
  onToggle: () => void;
}) {
  const toneClasses = FILTER_TONES[tone];

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      title={
        active
          ? "Show everything recently added"
          : "Show only titles matching your taste"
      }
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border pl-2.5 pr-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? toneClasses.active
          : "border-white/10 bg-background/40 text-muted-foreground hover:border-white/20 hover:text-foreground",
      )}
    >
      <Sparkles className="h-3 w-3" />
      For You
      <span
        className={cn(
          "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none tabular-nums",
          active ? toneClasses.count : "bg-white/10 text-foreground/80",
        )}
      >
        {count}
      </span>
    </button>
  );
}
