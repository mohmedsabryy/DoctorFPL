"use client";

import { ChevronRight, Star } from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type { PriceChangePlayerItem } from "@/lib/price-changes-types";
import { cn } from "@/lib/utils";

/**
 * Unified pinned Player table cell shared across BOTH Predictions and
 * Recent Price Changes tabs for pixel-identical RTL/LTR alignment, zero
 * horizontal overflow, and a crisp trailing arrow cue opening the chart modal.
 */
export function PricePlayerCell({
  player,
  locale,
  isWatched = false,
  onToggleWatch,
}: {
  player: PriceChangePlayerItem;
  locale: Locale;
  isWatched?: boolean;
  onToggleWatch?: (playerId: number) => void;
}) {
  const copy = getDictionary(locale).priceChanges;

  return (
    <div className="pc-sticky-inner flex items-center gap-1.5 sm:gap-2">
      {onToggleWatch ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWatch(player.id);
          }}
          aria-label={format(
            isWatched ? copy.watchRemoveAria : copy.watchAddAria,
            { name: player.webName }
          )}
          className={cn(
            "hidden size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors lg:inline-flex",
            isWatched
              ? "text-gold-strong"
              : "text-slate-300 hover:text-navy"
          )}
        >
          <Star
            aria-hidden="true"
            className={cn("size-3.5", isWatched && "fill-current")}
          />
        </button>
      ) : null}

      <div className="relative size-7.5 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 sm:size-8.5">
        <PlayerImage
          code={player.code}
          alt={player.webName}
          size={110}
          className="size-full object-cover object-top"
        />
        {player.status !== "a" ? (
          <span
            aria-hidden="true"
            className={cn(
              "absolute end-0.5 top-0.5 size-2 rounded-full ring-1 ring-white",
              player.chanceOfPlaying !== null && player.chanceOfPlaying >= 75
                ? "bg-status-doubtful"
                : "bg-danger"
            )}
          />
        ) : null}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1">
          <span
            dir="ltr"
            className="truncate text-xs font-extrabold text-navy sm:text-sm"
          >
            {player.webName}
          </span>
          {isWatched ? (
            <Star
              aria-hidden="true"
              className="size-3 shrink-0 fill-current text-gold-strong lg:hidden"
            />
          ) : null}
        </div>
        <div className="mt-0.5 flex items-center gap-1">
          <TeamBadge
            code={player.teamCode}
            shortName={player.teamShort}
            className="size-3.5 shrink-0"
          />
          <span dir="ltr" className="text-chip-gw font-bold text-slate-500">
            {player.teamShort}
          </span>
          <PositionBadge
            positionId={player.positionId}
            label={player.positionShort}
            className="px-1 py-0 text-chip-gw"
          />
        </div>
      </div>

      <span
        aria-hidden="true"
        className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400 transition-colors group-hover:bg-navy group-hover:text-pitch sm:size-5"
      >
        <ChevronRight className="size-3 rtl:rotate-180" />
      </span>
    </div>
  );
}
