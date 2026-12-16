import {
  getTasteSpectrumPosition,
  type TasteSpectrumStop,
} from "@/lib/taste-badges";
import { cn } from "@/lib/utils";

const TIER_TONES: Record<string, { idle: string; active: string }> = {
  specialist: { idle: "bg-purple-500/20", active: "bg-purple-400" },
  curated: { idle: "bg-blue-500/20", active: "bg-blue-400" },
  explorer: { idle: "bg-emerald-500/20", active: "bg-emerald-400" },
  omnivore: { idle: "bg-amber-500/20", active: "bg-amber-400" },
  steady: { idle: "bg-emerald-500/20", active: "bg-emerald-400" },
  shifting: { idle: "bg-blue-500/20", active: "bg-blue-400" },
  "new-era": { idle: "bg-amber-500/20", active: "bg-amber-400" },
};

const FALLBACK_TONE = { idle: "bg-white/10", active: "bg-white/70" };

interface TasteSpectrumProps<Tier extends string> {
  spectrum: readonly TasteSpectrumStop<Tier>[];
  score: number;
  activeTier: Tier;
  ariaLabel: string;
  size?: "sm" | "lg";
  className?: string;
}

/**
 * Tier-segmented scale with a marker. Segments are equal width so each label
 * sits under its own band, and the marker is interpolated inside the band the
 * score falls in.
 */
export function TasteSpectrum<Tier extends string>({
  spectrum,
  score,
  activeTier,
  ariaLabel,
  size = "sm",
  className,
}: TasteSpectrumProps<Tier>) {
  const position = getTasteSpectrumPosition({ score, spectrum });
  const markerLeft = Math.max(1.5, Math.min(98.5, position));
  const isLarge = size === "lg";

  return (
    <div className={cn("w-full", className)} role="img" aria-label={ariaLabel}>
      <div className={cn("relative", isLarge ? "py-2" : "py-1.5")}>
        <div className="flex gap-1">
          {spectrum.map((stop) => {
            const tone = TIER_TONES[stop.tier] ?? FALLBACK_TONE;
            const isActive = stop.tier === activeTier;
            return (
              <div
                key={stop.tier}
                className={cn(
                  "flex-1 rounded-full transition-colors",
                  isLarge ? "h-2.5" : "h-2",
                  isActive ? tone.active : tone.idle,
                  isActive && "opacity-80",
                )}
              />
            );
          })}
        </div>
        <div
          className={cn(
            "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_0_3px_rgba(0,0,0,0.55),0_2px_8px_rgba(0,0,0,0.6)]",
            isLarge ? "h-6 w-1.5" : "h-4 w-1",
          )}
          style={{ left: `${markerLeft}%` }}
        />
      </div>
      <div className="mt-1 flex gap-1">
        {spectrum.map((stop) => (
          <span
            key={stop.tier}
            className={cn(
              "flex-1 truncate text-center",
              isLarge ? "text-xs" : "text-[11px]",
              stop.tier === activeTier
                ? "font-medium text-foreground"
                : "text-muted-foreground/70",
            )}
          >
            {stop.label}
          </span>
        ))}
      </div>
    </div>
  );
}
