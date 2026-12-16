"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, Plus } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type { EditorialClubBadge } from "@/lib/content-types";
import { getRealFormationSpec } from "@/lib/lineups-formations";
import type {
  FormationSlotSpec,
  LineupPlayerData,
  RealFormationId,
} from "@/lib/lineups-types";
import { formatPitchDisplayName } from "@/lib/pitch-squad";
import { availabilityKind } from "@/lib/player-badges";
import { parsePlayerInjury } from "@/lib/player-news";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";

/**
 * Crisp vertical half-pitch markings SVG (top 18-yard + 6-yard penalty box
 * framing the goalkeeper; bottom halfway line + upward center-circle arc
 * framing the striker) styled in DoctorFPL's broadcast identity.
 */
function TacticalPitchMarkingsSvg() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 540"
      preserveAspectRatio="none"
      fill="none"
      className="pointer-events-none absolute inset-0 size-full opacity-25"
    >
      {/* Outer field boundary */}
      <rect
        x="4"
        y="2"
        width="392"
        height="536"
        rx="4"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      {/* Top 18-yard penalty area (Goalkeeper end) */}
      <rect
        x="82"
        y="2"
        width="236"
        height="96"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      {/* Top 6-yard goal box */}
      <rect
        x="140"
        y="2"
        width="120"
        height="38"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      {/* Top penalty spot & D-arc */}
      <circle
        cx="200"
        cy="68"
        r="2.4"
        fill="currentColor"
        className="text-pitch"
      />
      <path
        d="M 152 98 A 48 48 0 0 0 248 98"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      {/* Bottom center-circle semicircle framing the attacking line */}
      <path
        d="M 126 538 A 74 74 0 0 1 274 538"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      <circle
        cx="200"
        cy="534"
        r="2.8"
        fill="currentColor"
        className="text-pitch"
      />
      {/* Subtle top corner arcs */}
      <path
        d="M 4 16 A 14 14 0 0 0 18 2"
        stroke="currentColor"
        strokeWidth="1.4"
        className="text-white"
      />
      <path
        d="M 382 2 A 14 14 0 0 0 396 16"
        stroke="currentColor"
        strokeWidth="1.4"
        className="text-white"
      />
    </svg>
  );
}

function resolveFplFlag(player: LineupPlayerData): {
  tone: "doubt" | "out";
  shortBadge: string;
} | null {
  const kind = availabilityKind(player.status);
  if (kind === "doubtful") {
    const pct =
      player.chanceOfPlaying !== null &&
      player.chanceOfPlaying > 0 &&
      player.chanceOfPlaying < 100
        ? `${player.chanceOfPlaying}%`
        : "!";
    return { tone: "doubt", shortBadge: pct };
  }
  if (kind === "injured" || kind === "suspended" || kind === "unavailable") {
    return { tone: "out", shortBadge: "!" };
  }
  if (
    player.chanceOfPlaying !== null &&
    player.chanceOfPlaying > 0 &&
    player.chanceOfPlaying < 100
  ) {
    return { tone: "doubt", shortBadge: `${player.chanceOfPlaying}%` };
  }
  return null;
}

function formatPriceTenths(nowCost: number): string {
  return `£${(nowCost / 10).toFixed(1)}m`;
}

function startPctBadgeClass(pct: number): string {
  if (pct >= 80) return "lineup-pct-high";
  if (pct >= 65) return "lineup-pct-med";
  return "lineup-pct-low";
}

export type PlayerSlotLayoutVariant =
  | "vertical"
  | "horizontal"
  | "horizontal-dense";

function PlayerSlotVisual({
  player,
  slotSpec,
  compact,
  wideRow,
  layoutVariant = "vertical",
  adminMode,
  startProbability,
  isSelected,
  isHighlighted,
  isDragOver,
}: {
  player: LineupPlayerData;
  slotSpec: FormationSlotSpec;
  compact: boolean;
  wideRow: boolean;
  layoutVariant?: PlayerSlotLayoutVariant;
  adminMode: boolean;
  startProbability?: number | null;
  isSelected: boolean;
  isHighlighted: boolean;
  isDragOver: boolean;
}) {
  const flag = resolveFplFlag(player);
  const displayName = formatPitchDisplayName(player.webName, "en");
  const isHorizontal = layoutVariant !== "vertical";

  const cardWidthClass =
    layoutVariant === "horizontal-dense"
      ? "w-full max-w-[var(--lineup-horiz-dense-card-max-w)]"
      : layoutVariant === "horizontal"
        ? "w-full max-w-[var(--lineup-horiz-card-max-w)]"
        : compact
          ? "w-full max-w-[var(--lineup-card-compact-max-w)]"
          : "w-full max-w-[var(--lineup-card-max-w)] sm:max-w-[var(--lineup-card-sm-max-w)]";

  const portraitSizeClass =
    layoutVariant === "horizontal-dense"
      ? "size-[var(--lineup-horiz-portrait-wide-size)]"
      : layoutVariant === "horizontal"
        ? wideRow
          ? "size-[var(--lineup-horiz-portrait-wide-size)]"
          : "size-[var(--lineup-horiz-portrait-size)]"
        : wideRow
          ? "size-[var(--lineup-portrait-wide-size)] sm:size-[var(--lineup-portrait-size)]"
          : compact
            ? "size-[var(--lineup-portrait-compact-size)] sm:size-[var(--lineup-portrait-size)]"
            : "size-[var(--lineup-portrait-size)] sm:size-[var(--lineup-portrait-sm-size)]";

  const showStartPct =
    !adminMode &&
    typeof startProbability === "number" &&
    Number.isFinite(startProbability);

  return (
    <div
      className={cn(
        "group relative mx-auto flex flex-col items-center select-none",
        cardWidthClass
      )}
    >
      {/* Enlarged Portrait Studio Frame */}
      <div
        className={cn(
          "lineup-player-frame lineup-player-frame-interactive relative flex items-end justify-center overflow-hidden rounded-xl",
          portraitSizeClass,
          isSelected && "lineup-player-frame-selected",
          !isSelected && isHighlighted && "lineup-player-frame-highlight",
          isDragOver && "lineup-player-frame-dragover"
        )}
      >
        <PlayerImage
          code={player.code}
          alt={player.webName}
          size={110}
          className="lineup-portrait-zoom size-full object-contain object-top"
        />
      </div>

      {/* Official FPL Injury / Doubt Badge (Anchored outside face area) */}
      {flag ? (
        <span
          dir="ltr"
          className={cn(
            "pointer-events-none absolute -top-1 end-0 z-20 inline-flex min-w-4.5 items-center justify-center rounded-full px-1 py-0.5 font-heading text-chip-gw leading-none font-black tabular-nums",
            flag.tone === "doubt" ? "lineup-flag-doubt" : "lineup-flag-out"
          )}
        >
          {flag.shortBadge}
        </span>
      ) : null}

      {/* Tactical Role Pill (Admin Mode only for crystal-clear real-football positioning) */}
      {adminMode ? (
        <span
          dir="ltr"
          className="lineup-role-pill pointer-events-none absolute -top-1 start-0 z-20 rounded px-1 py-0.5 font-sans text-chip-gw leading-none font-bold"
        >
          {slotSpec.role}
        </span>
      ) : null}

      {/* Crisp Start % Pill (shown on `/lineups`, cleanly anchored below portrait) */}
      {showStartPct ? (
        <span
          dir="ltr"
          className={cn(
            "pointer-events-none z-20 -mt-2.5 mb-0.5 inline-flex items-center rounded-md px-1.5 py-0.5 font-heading text-chip-gw leading-none font-black tabular-nums",
            startPctBadgeClass(startProbability)
          )}
        >
          {`${startProbability}%`}
        </span>
      ) : null}

      {/* Larger Dark Navy Nameplate */}
      <div
        className={cn(
          "lineup-player-nameplate z-10 w-full rounded-md px-1.5 py-0.5 text-center",
          showStartPct ? "" : "-mt-1.5"
        )}
      >
        <span
          dir="ltr"
          className={cn(
            "block truncate font-sans font-extrabold leading-tight text-white",
            isHorizontal
              ? wideRow || layoutVariant === "horizontal-dense"
                ? "text-chip-gw"
                : "text-micro"
              : wideRow
                ? "text-chip-gw sm:text-micro"
                : compact || displayName.sizeTier === "compact"
                  ? "text-micro"
                  : "text-micro sm:text-xs"
          )}
        >
          {displayName.label}
        </span>
      </div>
    </div>
  );
}

export function PublicPlayerSlot({
  player,
  slotSpec,
  locale,
  compact,
  wideRow,
  layoutVariant = "vertical",
  startProbability,
  isHighlighted,
}: {
  player: LineupPlayerData;
  slotSpec: FormationSlotSpec;
  locale: Locale;
  compact: boolean;
  wideRow: boolean;
  layoutVariant?: PlayerSlotLayoutVariant;
  startProbability?: number | null;
  isHighlighted: boolean;
}) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;
  const availability = availabilityKind(player.status);
  const injury = parsePlayerInjury({
    news: player.news,
    newsAr: player.newsAr,
    availability,
    chanceOfPlaying: player.chanceOfPlaying,
    locale,
    dictionary: dict,
  });
  const isHorizontal = layoutVariant !== "vertical";

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          className={cn(
            "flex cursor-pointer justify-center rounded-xl focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none",
            isHorizontal ? "w-full shrink-0" : "min-w-0 flex-1"
          )}
        >
          <PlayerSlotVisual
            player={player}
            slotSpec={slotSpec}
            compact={compact}
            wideRow={wideRow}
            layoutVariant={layoutVariant}
            adminMode={false}
            startProbability={startProbability}
            isSelected={false}
            isHighlighted={isHighlighted}
            isDragOver={false}
          />
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          dir={dirFor(locale)}
          side="top"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-60 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl focus:outline-none"
        >
          <div className="flex items-center gap-2.5">
            <div className="flex size-11 shrink-0 items-end justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <PlayerImage
                code={player.code}
                alt={player.webName}
                size={110}
                className="size-full object-contain object-top"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p
                dir="ltr"
                className="truncate text-start font-heading text-sm font-extrabold text-navy"
              >
                {player.webName}
              </p>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span
                  dir="ltr"
                  className="rounded bg-slate-100 px-1.5 py-0.5 font-sans text-chip-gw font-extrabold text-navy"
                >
                  {slotSpec.role}
                </span>
                <span
                  dir="ltr"
                  className="font-sans text-micro font-semibold text-slate-500 tabular-nums"
                >
                  {formatPriceTenths(player.nowCost)}
                </span>
                {player.selectedByPercent !== null ? (
                  <span
                    dir="ltr"
                    className="font-sans text-micro font-semibold text-slate-500 tabular-nums"
                  >
                    {`${player.selectedByPercent.toFixed(1)}%`}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {injury ? (
            <div
              className={cn(
                "mt-2.5 rounded-xl border px-2.5 py-2 text-xs",
                injury.severity === "doubt"
                  ? "border-gold/45 bg-gold-soft text-gold-strong"
                  : "border-danger/30 bg-danger/10 text-fdr-5"
              )}
            >
              <div className="flex items-center justify-between gap-1.5 font-extrabold">
                <span>{injury.statusLabel}</span>
                {injury.chanceText ? (
                  <span className="text-micro">{injury.chanceText}</span>
                ) : null}
              </div>
              <p className="mt-0.5 text-micro leading-snug opacity-90">
                {injury.reasonText}
              </p>
              {injury.returnText ? (
                <p className="mt-0.5 text-micro font-bold opacity-95">
                  {injury.returnText}
                </p>
              ) : null}
            </div>
          ) : null}

          <Link
            href={localePath(locale, `/players?player=${player.id}`)}
            className="mt-2.5 flex h-8 w-full items-center justify-center gap-1 rounded-xl bg-navy text-xs font-bold text-white transition-colors hover:bg-navy-light"
          >
            <span>{copy.viewFullPlayerProfile}</span>
            <ArrowUpRight aria-hidden="true" className="size-3.5 text-pitch" />
          </Link>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export type ClubLineupPitchProps = {
  team: EditorialClubBadge;
  formation: RealFormationId;
  /** Map of slot index (`0..10`) -> player data. */
  slotsMap: ReadonlyMap<number, LineupPlayerData>;
  /** Optional map of slot index (`0..10`) -> start likelihood `%` (rendered on `/lineups`). */
  startProbMap?: ReadonlyMap<number, number>;
  locale: Locale;
  updatedAt?: string | null;
  /** Hide the top club gradient banner when rendered inside a parent header (e.g. mobile match toggle). */
  hideHeader?: boolean;
  /** Stretch cleanly on desktop (`lg+`) to align with the 11-row Starting XI table. */
  matchDesktopTableHeight?: boolean;
  /** Compact spacing for embedded `/fixtures` match panels. */
  compact?: boolean;
  /** Highlight matching player IDs (e.g. search hit). */
  highlightedPlayerIds?: ReadonlySet<number>;
  /** Admin interactive editing mode (tap-to-swap + drag-and-drop + role labels). */
  adminMode?: boolean;
  selectedSlot?: number | null;
  onSelectSlot?: (slot: number) => void;
  /** Drag-and-drop handlers (desktop Admin convenience). */
  onDropSlotOnSlot?: (fromSlot: number, toSlot: number) => void;
  onDropPlayerOnSlot?: (playerId: number, toSlot: number) => void;
  /** Optional corner floating control overlaid on the empty upper-GK corner of the pitch. */
  topCornerSlot?: ReactNode;
  className?: string;
};

/**
 * Shared Real-Football Tactical Lineup Pitch:
 * Supports 4-row, 5-row (`4-2-3-1`, `3-4-2-1`, `4-3-2-1`, `4-1-4-1`, `4-4-1-1`),
 * and 6-row (`4-1-2-1-2`) authentic Premier League formations across `/lineups`,
 * `/fixtures`, and `/admin/lineups/edit`.
 */
export function ClubLineupPitch({
  team,
  formation,
  slotsMap,
  startProbMap,
  locale,
  updatedAt,
  hideHeader = false,
  matchDesktopTableHeight = false,
  compact = false,
  highlightedPlayerIds,
  adminMode = false,
  selectedSlot = null,
  onSelectSlot,
  onDropSlotOnSlot,
  onDropPlayerOnSlot,
  topCornerSlot,
  className,
}: ClubLineupPitchProps) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;
  const spec = getRealFormationSpec(formation);
  const visual = getClubManagerVisual(team.shortName);
  const clubLabel = clubDisplayName(
    { name: team.nameEn, shortName: team.shortName, nameAr: team.nameAr },
    locale,
    dict
  );

  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);

  const pitchMinHeightClass = adminMode
    ? "min-h-[var(--lineup-pitch-admin-min-h)]"
    : compact
      ? spec.rowCount >= 6
        ? "min-h-[var(--lineup-pitch-6-compact-min-h)]"
        : spec.rowCount === 5
          ? "min-h-[var(--lineup-pitch-5-compact-min-h)]"
          : "min-h-[var(--lineup-pitch-4-compact-min-h)]"
      : spec.rowCount >= 6
        ? "min-h-[var(--lineup-pitch-6-min-h)]"
        : spec.rowCount === 5
          ? "min-h-[var(--lineup-pitch-5-min-h)]"
          : "min-h-[var(--lineup-pitch-4-min-h)]";

  const rowGapClass =
    spec.rowCount >= 6
      ? "gap-1.5"
      : spec.rowCount === 5
        ? compact
          ? "gap-1.5"
          : "gap-2 sm:gap-2.5"
        : compact
          ? "gap-2"
          : "gap-2.5 sm:gap-3";

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-slate-300/80 bg-navy-deep shadow-xs",
        className
      )}
    >
      {/* Optional Club-Colored Broadcast Header Strip */}
      {!hideHeader ? (
        <div
          className={cn(
            "relative flex items-center justify-between gap-2 overflow-hidden border-b border-white/15 px-3 py-2.5 text-white",
            visual.gradientClass
          )}
        >
          <div aria-hidden="true" className="lineup-club-header-scrim" />

          <div className="relative z-10 flex min-w-0 items-center gap-2">
            <div className="press-card-crest-halo flex size-7.5 shrink-0 items-center justify-center rounded-full p-1">
              <TeamBadge
                code={team.code}
                shortName={team.shortName}
                className="size-5.5 object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="truncate font-heading text-sm font-extrabold leading-tight text-white">
                {clubLabel}
              </p>
              {updatedAt ? (
                <p className="text-chip-gw leading-tight text-white/75">
                  {copy.updatedAtLabel}{" "}
                  <LocalTime
                    iso={updatedAt}
                    locale={locale}
                    variant="editorialDate"
                  />
                </p>
              ) : null}
            </div>
          </div>

          <span
            dir="ltr"
            aria-label={format(copy.formationAria, { formation })}
            className="relative z-10 shrink-0 rounded-lg border border-white/25 bg-navy-deep/75 px-2 py-0.5 font-heading text-xs font-black tracking-wide text-pitch tabular-nums"
          >
            {formation}
          </span>
        </div>
      ) : null}

      {/* Tactical Multi-Line Pitch Canvas (always LTR horizontally so Team Right RB/RW sits viewer-left & Team Left LB/LW sits viewer-right when GK is at top) */}
      <div
        dir="ltr"
        className={cn(
          "lineup-pitch-stage relative flex flex-col justify-between px-2 py-3 sm:px-3 sm:py-3.5",
          pitchMinHeightClass,
          matchDesktopTableHeight &&
            "lg:min-h-[var(--lineup-pitch-desktop-min-h)]",
          rowGapClass
        )}
      >
        <TacticalPitchMarkingsSvg />

        {topCornerSlot ? (
          <div
            className={cn(
              "absolute top-2.5 z-30",
              locale === "ar" ? "end-2.5" : "start-2.5"
            )}
          >
            {topCornerSlot}
          </div>
        ) : null}

        {spec.rows.map((row) => {
          const wideRow = row.slots.length >= 5;
          return (
            <div
              key={`${spec.id}-row-${row.rowIndex}`}
              className={cn(
                "relative z-10 flex w-full flex-nowrap items-start justify-around",
                wideRow ? "gap-0.5 sm:gap-1" : "gap-1.5 sm:gap-2"
              )}
            >
              {row.slots.map((slotSpec) => {
                const player = slotsMap.get(slotSpec.slot) ?? null;
                const slotStartProb = startProbMap?.get(slotSpec.slot) ?? null;
                const isSelected = adminMode && selectedSlot === slotSpec.slot;
                const isDragOver = adminMode && dragOverSlot === slotSpec.slot;
                const isHighlighted = Boolean(
                  player && highlightedPlayerIds?.has(player.id)
                );

                if (adminMode) {
                  return (
                    <div
                      key={slotSpec.slot}
                      draggable={Boolean(player)}
                      onDragStart={(e) => {
                        if (!player) return;
                        e.dataTransfer.setData(
                          "application/x-doctorfpl-slot",
                          String(slotSpec.slot)
                        );
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverSlot !== slotSpec.slot) {
                          setDragOverSlot(slotSpec.slot);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverSlot === slotSpec.slot) {
                          setDragOverSlot(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverSlot(null);
                        const fromSlotRaw = e.dataTransfer.getData(
                          "application/x-doctorfpl-slot"
                        );
                        if (fromSlotRaw !== "") {
                          const fromSlot = Number(fromSlotRaw);
                          if (
                            Number.isInteger(fromSlot) &&
                            fromSlot !== slotSpec.slot
                          ) {
                            onDropSlotOnSlot?.(fromSlot, slotSpec.slot);
                          }
                          return;
                        }
                        const playerIdRaw = e.dataTransfer.getData(
                          "application/x-doctorfpl-player"
                        );
                        if (playerIdRaw !== "") {
                          const playerId = Number(playerIdRaw);
                          if (Number.isInteger(playerId) && playerId > 0) {
                            onDropPlayerOnSlot?.(playerId, slotSpec.slot);
                          }
                        }
                      }}
                      className="flex min-w-0 flex-1 justify-center"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectSlot?.(slotSpec.slot)}
                        className="flex w-full cursor-pointer justify-center rounded-xl focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                      >
                        {player ? (
                          <PlayerSlotVisual
                            player={player}
                            slotSpec={slotSpec}
                            compact={compact}
                            wideRow={wideRow}
                            adminMode
                            isSelected={isSelected}
                            isHighlighted={isHighlighted}
                            isDragOver={isDragOver}
                          />
                        ) : (
                          <div
                            className={cn(
                              "lineup-empty-slot mx-auto flex w-full max-w-[var(--lineup-card-max-w)] flex-col items-center justify-center gap-1 rounded-xl py-2.5 text-white sm:max-w-[var(--lineup-card-sm-max-w)]",
                              isSelected && "lineup-player-frame-selected",
                              isDragOver && "lineup-player-frame-dragover"
                            )}
                          >
                            <Plus
                              aria-hidden="true"
                              className="size-4 text-pitch"
                            />
                            <span
                              dir="ltr"
                              className="font-sans text-chip-gw font-extrabold tracking-wide text-white/90"
                            >
                              {slotSpec.role}
                            </span>
                          </div>
                        )}
                      </button>
                    </div>
                  );
                }

                // Public read-only view
                if (!player) {
                  return (
                    <div
                      key={slotSpec.slot}
                      className="flex min-w-0 flex-1 justify-center"
                    >
                      <div className="lineup-empty-slot mx-auto flex size-10 items-center justify-center rounded-xl text-chip-gw font-bold text-white/75">
                        {slotSpec.role}
                      </div>
                    </div>
                  );
                }

                return (
                  <PublicPlayerSlot
                    key={slotSpec.slot}
                    player={player}
                    slotSpec={slotSpec}
                    locale={locale}
                    compact={compact}
                    wideRow={wideRow}
                    startProbability={slotStartProb}
                    isHighlighted={isHighlighted}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
