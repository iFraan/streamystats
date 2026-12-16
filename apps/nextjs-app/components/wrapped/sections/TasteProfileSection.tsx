"use client";

import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Compass,
  type LucideIcon,
  Sparkles,
} from "lucide-react";
import { motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { TasteSpectrum } from "@/components/TasteSpectrum";
import type { WrappedTasteInsights } from "@/lib/db/taste-badges";
import { getInternalUrl } from "@/lib/server-url";
import {
  ECLECTICISM_SPECTRUM,
  getEclecticismBadge,
  getTasteDriftBadge,
} from "@/lib/taste-badges";
import { formatTasteMatchPercent } from "@/lib/taste-similarity";
import type { ServerPublic } from "@/lib/types";
import { cn, formatDuration, getJellyfinImageUrl } from "@/lib/utils";
import {
  AccentHighlight,
  Highlight,
  SectionDescription,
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

interface ShiftColumnItem {
  id: string;
  name: string;
}

const VIEWPORT = { once: true, margin: "-100px" } as const;

function ShiftColumn({
  icon: Icon,
  label,
  tone,
  genres,
  items,
  serverId,
}: {
  icon: LucideIcon;
  label: string;
  tone: "toward" | "away";
  genres: string[];
  items: ShiftColumnItem[];
  serverId: number;
}) {
  const isToward = tone === "toward";

  return (
    <div className="space-y-4">
      <p
        className={cn(
          "flex items-center gap-2 text-sm font-semibold uppercase tracking-wider",
          isToward ? "text-blue-300" : "text-white/50",
        )}
      >
        <Icon className="h-4 w-4" strokeWidth={1.75} />
        {label}
      </p>
      {genres.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {genres.map((genre) => (
            <span
              key={genre}
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-xs font-medium",
                isToward
                  ? "border-blue-400/30 bg-blue-400/10 text-blue-200"
                  : "border-white/10 bg-white/5 text-white/60",
              )}
            >
              {genre}
            </span>
          ))}
        </div>
      )}
      {items.length > 0 && (
        <ol className="space-y-2">
          {items.map((item, index) => (
            <motion.li
              key={item.id}
              initial={{ opacity: 0, x: -12 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={VIEWPORT}
              transition={{ duration: 0.4, delay: 0.25 + index * 0.06 }}
            >
              <Link
                href={`/servers/${serverId}/library/${item.id}`}
                className="group flex items-baseline gap-3"
              >
                <span className="w-6 shrink-0 text-sm font-black tabular-nums text-white/25">
                  .{(index + 1).toString().padStart(2, "0")}
                </span>
                <span
                  className={cn(
                    "truncate text-sm font-medium transition-colors group-hover:text-blue-300",
                    isToward ? "text-white/90" : "text-white/60",
                  )}
                >
                  {item.name}
                </span>
              </Link>
            </motion.li>
          ))}
        </ol>
      )}
    </div>
  );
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
  const shift = insights.yearOverYearShift;
  const outlier = insights.outlierWatch;

  if (!eclecticismBadge && !shiftBadge && !outlier) {
    return null;
  }

  const outlierImageUrl = outlier
    ? getJellyfinImageUrl(
        getInternalUrl(server),
        outlier.item.id,
        outlier.item.primaryImageTag,
      )
    : null;
  const article =
    eclecticismBadge && /^[AEIOU]/i.test(eclecticismBadge.label) ? "An" : "A";

  return (
    <section className="relative py-28 px-4 md:px-8 overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-br from-blue-950/30 via-transparent to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-tl from-purple-950/20 via-transparent to-transparent" />

      <div className="max-w-6xl mx-auto relative">
        <SectionHeader
          icon={Compass}
          label="Your taste DNA"
          title={
            eclecticismBadge ? (
              <>
                {article}{" "}
                <span className="text-blue-400">{eclecticismBadge.label}</span>{" "}
                Year
              </>
            ) : (
              "How Your Taste Evolved"
            )
          }
        />

        {eclecticismBadge && insights.eclecticism && (
          <>
            <SectionDescription>
              Across{" "}
              <Highlight>
                {insights.eclecticism.itemCount} embedded titles
              </Highlight>{" "}
              in {year}, your taste eclecticism landed at{" "}
              <AccentHighlight>
                {eclecticismBadge.scorePercent}%
              </AccentHighlight>
              . <Tagline>{eclecticismBadge.description}</Tagline>
            </SectionDescription>

            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="mb-20 flex flex-col gap-8 md:flex-row md:items-end md:gap-16"
            >
              <div className="flex gap-8 md:gap-12">
                <div>
                  <p className="text-3xl md:text-4xl font-bold tabular-nums">
                    {eclecticismBadge.scorePercent}%
                  </p>
                  <p className="text-sm text-white/50 mt-1">eclecticism</p>
                </div>
                <div>
                  <p className="text-3xl md:text-4xl font-bold tabular-nums">
                    {insights.eclecticism.itemCount}
                  </p>
                  <p className="text-sm text-white/50 mt-1">titles profiled</p>
                </div>
              </div>
              <motion.div
                initial={{ opacity: 0, scaleX: 0.6 }}
                whileInView={{ opacity: 1, scaleX: 1 }}
                viewport={VIEWPORT}
                transition={{ duration: 0.7, delay: 0.35, ease: "easeOut" }}
                className="w-full max-w-xl origin-left"
              >
                <TasteSpectrum
                  spectrum={ECLECTICISM_SPECTRUM}
                  score={insights.eclecticism.score}
                  activeTier={eclecticismBadge.tier}
                  ariaLabel={`Taste eclecticism ${eclecticismBadge.scorePercent}%, ${eclecticismBadge.label}`}
                  size="lg"
                />
              </motion.div>
            </motion.div>
          </>
        )}

        <div className="grid grid-cols-1 gap-12 lg:grid-cols-2 lg:gap-16">
          {shiftBadge && shift && (
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT}
              transition={{ duration: 0.6, delay: 0.15 }}
            >
              <SubsectionHeader>Year-over-year shift</SubsectionHeader>
              <div className="mb-8 flex flex-wrap items-end gap-x-6 gap-y-3">
                <div className="flex items-center gap-3 text-3xl md:text-4xl font-bold tabular-nums">
                  <span className="text-white/35">{shift.previousYear}</span>
                  <ArrowRight
                    className="h-6 w-6 text-blue-400"
                    strokeWidth={1.75}
                  />
                  <span>{year}</span>
                </div>
                <p className="pb-1 text-lg text-white/60">
                  <span className="font-semibold text-blue-400 tabular-nums">
                    {shiftBadge.driftPercent}%
                  </span>{" "}
                  shift · {shiftBadge.label}
                </p>
              </div>
              <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
                <ShiftColumn
                  icon={ArrowUpRight}
                  label="Moved toward"
                  tone="toward"
                  genres={shift.movedTowardGenres}
                  items={shift.movedTowardItems}
                  serverId={serverId}
                />
                <ShiftColumn
                  icon={ArrowDownRight}
                  label="Moved away from"
                  tone="away"
                  genres={shift.movedAwayGenres}
                  items={shift.movedAwayItems}
                  serverId={serverId}
                />
              </div>
            </motion.div>
          )}

          {outlier && (
            <motion.div
              initial={{ opacity: 0, y: 40 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT}
              transition={{ duration: 0.6, delay: 0.25 }}
              className={cn(!shiftBadge && "lg:col-span-2")}
            >
              <SubsectionHeader>Plot twist of {year}</SubsectionHeader>
              <Link
                href={`/servers/${serverId}/library/${outlier.item.id}`}
                className="group relative block overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-xl shadow-black/40"
              >
                {outlierImageUrl && (
                  <Image
                    src={outlierImageUrl}
                    alt=""
                    fill
                    aria-hidden
                    className="scale-125 object-cover opacity-25 blur-2xl"
                    sizes="600px"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/60 to-black/30" />

                <div className="relative flex flex-col gap-6 p-6 sm:flex-row sm:items-center md:p-8">
                  <div className="relative aspect-[2/3] w-32 md:w-40 shrink-0 overflow-hidden rounded-xl bg-white/5 shadow-xl shadow-black/50">
                    {outlierImageUrl ? (
                      <Image
                        src={outlierImageUrl}
                        alt={outlier.item.name}
                        fill
                        className="object-cover transition-transform duration-500 group-hover:scale-105"
                        sizes="160px"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-white/30">
                        {outlier.item.name}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 space-y-3">
                    <p className="flex items-center gap-2 text-sm text-white/50 uppercase tracking-wider">
                      <Sparkles
                        className="h-4 w-4 text-blue-400"
                        strokeWidth={1.5}
                      />
                      Furthest from your taste
                    </p>
                    <h4 className="text-2xl md:text-3xl font-bold tracking-tight uppercase group-hover:text-blue-300 transition-colors">
                      {outlier.item.name}
                    </h4>
                    <div className="flex items-baseline gap-2">
                      <span className="text-4xl md:text-5xl font-black tabular-nums text-blue-400">
                        {formatTasteMatchPercent(outlier.similarity)}%
                      </span>
                      <span className="text-sm text-white/50">taste match</span>
                    </div>
                    <p className="text-sm md:text-base text-white/70 leading-relaxed max-w-md">
                      Your biggest comfort-zone break of {year}, yet you still
                      watched{" "}
                      <Highlight>
                        {formatDuration(
                          Math.round(outlier.playDurationSeconds),
                        )}
                      </Highlight>
                      {outlier.item.type === "Series" &&
                      outlier.episodeCount > 1
                        ? ` across ${outlier.episodeCount} episodes`
                        : ""}
                      . <Tagline>Curiosity wins.</Tagline>
                    </p>
                    {outlier.item.genres && outlier.item.genres.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {outlier.item.genres.slice(0, 3).map((genre) => (
                          <span
                            key={genre}
                            className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs text-white/70"
                          >
                            {genre}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </Link>
            </motion.div>
          )}
        </div>
      </div>
    </section>
  );
}
