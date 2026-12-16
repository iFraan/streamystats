"use client";

import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Compass,
  Sparkles,
} from "lucide-react";
import { motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { WrappedTasteInsights } from "@/lib/db/taste-badges";
import { getEclecticismBadge, getTasteDriftBadge } from "@/lib/taste-badges";
import { formatTasteMatchPercent } from "@/lib/taste-similarity";
import type { ServerPublic } from "@/lib/types";
import { cn, formatDuration, getJellyfinImageUrl } from "@/lib/utils";
import {
  AccentHighlight,
  Highlight,
  SectionHeader,
  SubsectionHeader,
  Tagline,
} from "./shared";

interface TasteProfileSectionProps {
  year: number;
  insights: WrappedTasteInsights | null;
  server: ServerPublic;
  serverId: number;
}

export function TasteProfileSection({
  year,
  insights,
  server,
  serverId,
}: TasteProfileSectionProps) {
  if (!insights) {
    return null;
  }

  const eclecticismBadge = getEclecticismBadge(insights.eclecticism?.score);
  const shiftBadge = getTasteDriftBadge(insights.yearOverYearShift?.driftScore);
  const outlier = insights.outlierWatch;

  if (!eclecticismBadge && !shiftBadge && !outlier) {
    return null;
  }

  const outlierImageUrl = outlier
    ? getJellyfinImageUrl(
        server.url,
        outlier.item.id,
        outlier.item.primaryImageTag,
      )
    : null;

  return (
    <section className="relative py-28 px-4 md:px-8 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-purple-950/30 via-transparent to-blue-950/20" />

      <div className="max-w-6xl mx-auto relative">
        <SectionHeader
          icon={Compass}
          label="Your taste DNA"
          title={
            eclecticismBadge
              ? `${/^[AEIOU]/i.test(eclecticismBadge.label) ? "An" : "A"} ${eclecticismBadge.label} Year`
              : "How Your Taste Evolved"
          }
        />

        {eclecticismBadge && insights.eclecticism && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-100px" }}
            transition={{ duration: 0.6, delay: 0.1 }}
            className="mb-14 space-y-6"
          >
            <div className="flex items-start gap-4">
              <div className="hidden md:block w-px self-stretch bg-gradient-to-b from-blue-400 to-transparent" />
              <p className="text-xl md:text-2xl text-white/70 max-w-2xl leading-relaxed">
                Across{" "}
                <Highlight>
                  {insights.eclecticism.itemCount} embedded titles
                </Highlight>{" "}
                in {year}, your taste eclecticism landed at{" "}
                <AccentHighlight>
                  {eclecticismBadge.scorePercent}%
                </AccentHighlight>
                . <Tagline>{eclecticismBadge.description}</Tagline>
              </p>
            </div>

            <div className="max-w-xl rounded-xl border border-white/10 bg-white/5 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs uppercase tracking-wider text-white/50">
                  Taste Spectrum
                </span>
                <Badge
                  variant="outline"
                  className={eclecticismBadge.badgeClassName}
                >
                  {eclecticismBadge.label} · {eclecticismBadge.scorePercent}%
                </Badge>
              </div>
              <div className="relative h-3 w-full overflow-hidden rounded-full bg-gradient-to-r from-purple-500/50 via-emerald-500/50 to-amber-500/50">
                <div
                  className="absolute top-0 bottom-0 w-2 -translate-x-1/2 rounded-full bg-white shadow-lg"
                  style={{
                    left: `${Math.max(3, Math.min(97, eclecticismBadge.scorePercent))}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-white/50">
                <span>Specialist</span>
                <span>Curated</span>
                <span>Explorer</span>
                <span>Omnivore</span>
              </div>
            </div>
          </motion.div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          {shiftBadge && insights.yearOverYearShift && (
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-100px" }}
              transition={{ duration: 0.6, delay: 0.15 }}
              className="rounded-2xl border border-white/10 bg-white/5 p-6 space-y-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-white/50 mb-1">
                    <Activity className="h-4 w-4 text-blue-400" />
                    Year-over-Year Shift
                  </div>
                  <h3 className="text-2xl font-bold">
                    {shiftBadge.driftPercent}% shift from{" "}
                    {insights.yearOverYearShift.previousYear}
                  </h3>
                </div>
                <Badge variant="outline" className={shiftBadge.badgeClassName}>
                  {shiftBadge.label}
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 space-y-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    Moved Toward
                  </p>
                  {insights.yearOverYearShift.movedTowardGenres.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {insights.yearOverYearShift.movedTowardGenres.map(
                        (genre) => (
                          <Badge
                            key={genre}
                            variant="secondary"
                            className="text-[11px]"
                          >
                            {genre}
                          </Badge>
                        ),
                      )}
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {insights.yearOverYearShift.movedTowardItems.map((item) => (
                      <Link
                        key={item.id}
                        href={`/servers/${serverId}/library/${item.id}`}
                        className="block truncate text-sm text-white/80 hover:text-blue-300 transition-colors"
                      >
                        {item.name}
                      </Link>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 space-y-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                    <ArrowDownRight className="h-3.5 w-3.5" />
                    Moved Away From
                  </p>
                  {insights.yearOverYearShift.movedAwayGenres.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {insights.yearOverYearShift.movedAwayGenres.map(
                        (genre) => (
                          <Badge
                            key={genre}
                            variant="secondary"
                            className="text-[11px]"
                          >
                            {genre}
                          </Badge>
                        ),
                      )}
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {insights.yearOverYearShift.movedAwayItems.map((item) => (
                      <Link
                        key={item.id}
                        href={`/servers/${serverId}/library/${item.id}`}
                        className="block truncate text-sm text-white/70 hover:text-blue-300 transition-colors"
                      >
                        {item.name}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {outlier && (
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-100px" }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className={cn(
                "rounded-2xl border border-white/10 bg-white/5 p-6",
                !shiftBadge && "lg:col-span-2",
              )}
            >
              <SubsectionHeader>Plot Twist of {year}</SubsectionHeader>
              <Link
                href={`/servers/${serverId}/library/${outlier.item.id}`}
                className="group flex flex-col gap-5 sm:flex-row sm:items-center"
              >
                <div className="relative aspect-[2/3] w-32 shrink-0 overflow-hidden rounded-xl bg-white/5 shadow-xl shadow-black/40">
                  {outlierImageUrl ? (
                    <Image
                      src={outlierImageUrl}
                      alt={outlier.item.name}
                      fill
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                      sizes="128px"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-white/40">
                      {outlier.item.name}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 min-w-0">
                  <Badge
                    variant="outline"
                    className="gap-1 border-amber-500/40 bg-amber-500/15 text-amber-300"
                  >
                    <Sparkles className="h-3 w-3" />
                    Only {formatTasteMatchPercent(outlier.similarity)}% taste
                    match
                  </Badge>
                  <h4 className="text-2xl font-bold tracking-tight group-hover:text-blue-300 transition-colors">
                    {outlier.item.name}
                  </h4>
                  <p className="text-sm text-white/70 leading-relaxed">
                    Your biggest comfort-zone break of {year} — farthest from
                    your usual taste profile, yet you still watched{" "}
                    <Highlight>
                      {formatDuration(Math.round(outlier.playDurationSeconds))}
                    </Highlight>
                    {outlier.item.type === "Series" && outlier.episodeCount > 1
                      ? ` across ${outlier.episodeCount} episodes`
                      : ""}
                    .
                  </p>
                  {outlier.item.genres && outlier.item.genres.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {outlier.item.genres.slice(0, 3).map((genre) => (
                        <Badge
                          key={genre}
                          variant="secondary"
                          className="text-xs"
                        >
                          {genre}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </Link>
            </motion.div>
          )}
        </div>
      </div>
    </section>
  );
}
