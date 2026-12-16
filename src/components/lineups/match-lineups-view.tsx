"use client";

import { useMemo, useState } from "react";
import { Clock, X } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import {
  ClubLineupPitch,
  PublicPlayerSlot,
} from "@/components/lineups/club-lineup-pitch";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import type { EditorialClubBadge } from "@/lib/content-types";
import { getRealFormationSpec } from "@/lib/lineups-formations";
import type {
  LineupPlayerData,
  PublicPredictedLineup,
} from "@/lib/lineups-types";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";

function buildSlotsMap(
  lineup: PublicPredictedLineup | null
): Map<number, LineupPlayerData> {
  const map = new Map<number, LineupPlayerData>();
  if (!lineup) return map;
  for (const item of lineup.players) {
    map.set(item.slot, item.player);
  }
  return map;
}

function resolveLocalizedDoctorNote(
  lineup: PublicPredictedLineup | null,
  locale: Locale
): string | null {
  if (!lineup) return null;
  const raw = locale === "ar" ? lineup.notesAr : lineup.notesEn;
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function DoctorNotesCornerPopover({
  team,
  note,
  locale,
  align = "end",
}: {
  team: EditorialClubBadge;
  note: string;
  locale: Locale;
  align?: "start" | "end";
}) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;
  const clubLabel = clubDisplayName(
    { name: team.nameEn, shortName: team.shortName, nameAr: team.nameAr },
    locale,
    dict
  );

  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          dir={dirFor(locale)}
          aria-label={format(copy.doctorNotesButtonAria, { club: clubLabel })}
          className="lineup-notes-corner-btn inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-2.5 font-heading text-chip-gw font-extrabold focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
        >
          <span
            aria-hidden="true"
            className="lineup-siren-icon shrink-0 text-xs"
          >
            🚨
          </span>
          <span>{copy.doctorNotesTitle}</span>
        </button>
      </PopoverPrimitive.Trigger>

      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          dir={dirFor(locale)}
          side="bottom"
          align={align}
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl focus:outline-none sm:w-80"
        >
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <div className="flex min-w-0 items-center gap-2">
              <TeamBadge
                code={team.code}
                shortName={team.shortName}
                className="size-5 shrink-0 object-contain"
              />
              <span className="truncate font-heading text-xs font-extrabold text-navy">
                {clubLabel}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-navy px-2 py-0.5 font-heading text-chip-gw font-extrabold text-white">
                <span
                  aria-hidden="true"
                  className="lineup-siren-icon text-micro"
                >
                  🚨
                </span>
                <span>{copy.doctorNotesTitle}</span>
              </span>
            </div>

            <PopoverPrimitive.Close
              aria-label={copy.doctorNotesCloseAria}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-navy"
            >
              <X aria-hidden="true" className="size-3.5" />
            </PopoverPrimitive.Close>
          </div>

          <p className="max-h-60 overflow-y-auto whitespace-pre-line text-xs leading-relaxed font-medium text-navy sm:text-sm">
            {note}
          </p>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

/**
 * Full-stadium horizontal pitch markings SVG for Desktop head-to-head lineups:
 * Left & Right penalty boxes + vertical halfway line + center circle + DoctorFPL
 * Mint center & penalty spots.
 */
function HorizontalFullPitchMarkingsSvg() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1000 440"
      preserveAspectRatio="none"
      fill="none"
      className="pointer-events-none absolute inset-0 size-full opacity-25"
    >
      {/* Outer field boundary */}
      <rect
        x="6"
        y="6"
        width="988"
        height="428"
        rx="6"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      {/* Halfway line + center circle + Mint center spot */}
      <line
        x1="500"
        y1="6"
        x2="500"
        y2="434"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      <circle
        cx="500"
        cy="220"
        r="64"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      <circle
        cx="500"
        cy="220"
        r="3.4"
        fill="currentColor"
        className="text-pitch"
      />
      {/* Left 18-yard + 6-yard penalty boxes + D-arc */}
      <rect
        x="6"
        y="92"
        width="136"
        height="256"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      <rect
        x="6"
        y="156"
        width="48"
        height="128"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      <circle
        cx="100"
        cy="220"
        r="2.6"
        fill="currentColor"
        className="text-pitch"
      />
      <path
        d="M 142 166 A 56 56 0 0 1 142 274"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      {/* Right 18-yard + 6-yard penalty boxes + D-arc */}
      <rect
        x="858"
        y="92"
        width="136"
        height="256"
        stroke="currentColor"
        strokeWidth="1.6"
        className="text-white"
      />
      <rect
        x="946"
        y="156"
        width="48"
        height="128"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      <circle
        cx="900"
        cy="220"
        r="2.6"
        fill="currentColor"
        className="text-pitch"
      />
      <path
        d="M 858 166 A 56 56 0 0 0 858 274"
        stroke="currentColor"
        strokeWidth="1.5"
        className="text-white"
      />
      {/* Four corner arcs */}
      <path
        d="M 6 20 A 14 14 0 0 0 20 6"
        stroke="currentColor"
        strokeWidth="1.4"
        className="text-white"
      />
      <path
        d="M 20 434 A 14 14 0 0 0 6 420"
        stroke="currentColor"
        strokeWidth="1.4"
        className="text-white"
      />
      <path
        d="M 980 6 A 14 14 0 0 0 994 20"
        stroke="currentColor"
        strokeWidth="1.4"
        className="text-white"
      />
      <path
        d="M 994 420 A 14 14 0 0 0 980 434"
        stroke="currentColor"
        strokeWidth="1.4"
        className="text-white"
      />
    </svg>
  );
}

function HorizontalClubHeaderHalf({
  team,
  lineup,
  side,
  locale,
}: {
  team: EditorialClubBadge;
  lineup: PublicPredictedLineup | null;
  side: "left" | "right";
  locale: Locale;
}) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;
  const visual = getClubManagerVisual(team.shortName);
  const clubLabel = clubDisplayName(
    { name: team.nameEn, shortName: team.shortName, nameAr: team.nameAr },
    locale,
    dict
  );
  const isRightSide = side === "right";

  return (
    <div
      className={cn(
        "relative flex items-center justify-between gap-2 overflow-hidden px-4 py-2.5 text-white",
        visual.gradientClass,
        isRightSide && "flex-row-reverse border-s border-white/15"
      )}
    >
      <div aria-hidden="true" className="lineup-club-header-scrim" />

      <div
        className={cn(
          "relative z-10 flex min-w-0 items-center gap-2.5",
          isRightSide && "flex-row-reverse text-end"
        )}
      >
        <div className="press-card-crest-halo flex size-8 shrink-0 items-center justify-center rounded-full p-1">
          <TeamBadge
            code={team.code}
            shortName={team.shortName}
            className="size-6 object-contain"
          />
        </div>
        <div className="min-w-0">
          <p
            dir="auto"
            className="truncate font-heading text-sm font-extrabold leading-tight text-white"
          >
            {clubLabel}
          </p>
          {lineup?.updatedAt ? (
            <p
              dir="auto"
              className="text-chip-gw leading-tight text-white/75"
            >
              {copy.updatedAtLabel}{" "}
              <LocalTime
                iso={lineup.updatedAt}
                locale={locale}
                variant="editorialDate"
              />
            </p>
          ) : null}
        </div>
      </div>

      {lineup ? (
        <span
          dir="ltr"
          aria-label={format(copy.formationAria, {
            formation: lineup.formation,
          })}
          className="relative z-10 shrink-0 rounded-lg border border-white/25 bg-navy-deep/75 px-2.5 py-0.5 font-heading text-xs font-black tracking-wide text-pitch tabular-nums"
        >
          {lineup.formation}
        </span>
      ) : null}
    </div>
  );
}

function HorizontalPitchTeamHalf({
  team,
  lineup,
  slotsMap,
  attackDirection,
  locale,
  highlightedPlayerIds,
}: {
  team: EditorialClubBadge;
  lineup: PublicPredictedLineup | null;
  slotsMap: ReadonlyMap<number, LineupPlayerData>;
  /** `ltr-attack`: GK far left attacking toward center; `rtl-attack`: GK far right attacking toward center. */
  attackDirection: "ltr-attack" | "rtl-attack";
  locale: Locale;
  highlightedPlayerIds?: ReadonlySet<number>;
}) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;
  const clubLabel = clubDisplayName(
    { name: team.nameEn, shortName: team.shortName, nameAr: team.nameAr },
    locale,
    dict
  );

  if (!lineup) {
    return (
      <div className="relative z-10 flex items-center justify-center p-6">
        <div
          dir="auto"
          className="lineup-horiz-pending-card flex max-w-xs flex-col items-center gap-2 rounded-2xl px-5 py-6 text-center backdrop-blur-xs"
        >
          <span className="inline-flex size-10 items-center justify-center rounded-full bg-white/10 text-pitch">
            <Clock aria-hidden="true" className="size-5" />
          </span>
          <p className="font-heading text-sm font-extrabold text-white">
            {copy.pendingLineupTitle}
          </p>
          <p className="text-xs leading-relaxed text-white/75">
            {format(copy.pendingLineupBody, { club: clubLabel })}
          </p>
        </div>
      </div>
    );
  }

  const spec = getRealFormationSpec(lineup.formation);
  const denseColumns = spec.rowCount >= 6;
  const orderedRows =
    attackDirection === "ltr-attack" ? spec.rows : [...spec.rows].reverse();
  const doctorNote = resolveLocalizedDoctorNote(lineup, locale);

  return (
    <div
      className={cn(
        "relative z-10 flex h-full w-full items-stretch justify-between gap-1.5 py-4 xl:gap-2",
        attackDirection === "ltr-attack"
          ? "ps-2.5 pe-5 xl:ps-4 xl:pe-6"
          : "ps-5 pe-2.5 xl:ps-6 xl:pe-4"
      )}
    >
      {doctorNote ? (
        <div
          className={cn(
            "absolute top-2.5 z-30",
            attackDirection === "ltr-attack" ? "start-2.5" : "end-2.5"
          )}
        >
          <DoctorNotesCornerPopover
            team={team}
            note={doctorNote}
            locale={locale}
            align={
              locale === "ar"
                ? attackDirection === "ltr-attack"
                  ? "end"
                  : "start"
                : attackDirection === "ltr-attack"
                  ? "start"
                  : "end"
            }
          />
        </div>
      ) : null}

      {orderedRows.map((row) => {
        const wideRow = row.slots.length >= 5;
        // Real-football flank alignment on a horizontal pitch:
        // - Attacking Left -> Right (`ltr-attack`): Team LEFT (LB/LW) sits at TOP, Team RIGHT (RB/RW) at BOTTOM.
        //   Since `row.slots` is ordered Team Right -> Team Left, reverse it top-to-bottom.
        // - Attacking Right -> Left (`rtl-attack`): Team RIGHT (RB/RW) sits at TOP, Team LEFT (LB/LW) at BOTTOM.
        //   `row.slots` is already Team Right -> Team Left, so keep it as-is.
        const verticalSlots =
          attackDirection === "ltr-attack"
            ? [...row.slots].reverse()
            : row.slots;

        return (
          <div
            key={`${team.id}-${spec.id}-col-${row.rowIndex}`}
            className={cn(
              "flex min-w-0 flex-1 flex-col items-center justify-around",
              wideRow ? "gap-1" : "gap-2"
            )}
          >
            {verticalSlots.map((slotSpec) => {
              const player = slotsMap.get(slotSpec.slot) ?? null;
              if (!player) {
                return (
                  <div
                    key={slotSpec.slot}
                    className="lineup-empty-slot mx-auto flex size-10 items-center justify-center rounded-xl text-chip-gw font-bold text-white/75"
                  >
                    {slotSpec.role}
                  </div>
                );
              }

              return (
                <PublicPlayerSlot
                  key={slotSpec.slot}
                  player={player}
                  slotSpec={slotSpec}
                  locale={locale}
                  compact
                  wideRow={wideRow}
                  layoutVariant={
                    denseColumns ? "horizontal-dense" : "horizontal"
                  }
                  isHighlighted={Boolean(highlightedPlayerIds?.has(player.id))}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Unified Desktop Head-to-Head Horizontal Full Pitch (`lg+`):
 * Renders both clubs attacking toward the center halfway line (`GK -> DEF -> MID -> FWD | FWD <- MID <- DEF <- GK`)
 * while matching the Home/Away side directly beneath `FixtureRow` in both EN (LTR) and AR (RTL).
 */
function UnifiedHorizontalMatchPitch({
  homeTeam,
  awayTeam,
  homeLineup,
  awayLineup,
  homeSlotsMap,
  awaySlotsMap,
  locale,
  highlightedPlayerIds,
}: {
  homeTeam: EditorialClubBadge;
  awayTeam: EditorialClubBadge;
  homeLineup: PublicPredictedLineup | null;
  awayLineup: PublicPredictedLineup | null;
  homeSlotsMap: ReadonlyMap<number, LineupPlayerData>;
  awaySlotsMap: ReadonlyMap<number, LineupPlayerData>;
  locale: Locale;
  highlightedPlayerIds?: ReadonlySet<number>;
}) {
  // Match FixtureRow left-to-right visual placement:
  // EN (LTR): Home sits Left, Away sits Right.
  // AR (RTL): Home sits Right, Away sits Left.
  const isRtl = locale === "ar";
  const leftSide = isRtl
    ? { team: awayTeam, lineup: awayLineup, slotsMap: awaySlotsMap }
    : { team: homeTeam, lineup: homeLineup, slotsMap: homeSlotsMap };
  const rightSide = isRtl
    ? { team: homeTeam, lineup: homeLineup, slotsMap: homeSlotsMap }
    : { team: awayTeam, lineup: awayLineup, slotsMap: awaySlotsMap };

  return (
    <div
      dir="ltr"
      className="overflow-hidden rounded-2xl border border-slate-300/80 bg-navy-deep shadow-xs"
    >
      {/* Split Broadcast Club Header Banner */}
      <div className="grid grid-cols-2 border-b border-white/15">
        <HorizontalClubHeaderHalf
          team={leftSide.team}
          lineup={leftSide.lineup}
          side="left"
          locale={locale}
        />
        <HorizontalClubHeaderHalf
          team={rightSide.team}
          lineup={rightSide.lineup}
          side="right"
          locale={locale}
        />
      </div>

      {/* Unified Horizontal Full-Stadium Pitch Canvas */}
      <div className="lineup-horiz-pitch-stage grid min-h-[var(--lineup-horiz-min-h)] grid-cols-2 items-stretch">
        <HorizontalFullPitchMarkingsSvg />

        <HorizontalPitchTeamHalf
          team={leftSide.team}
          lineup={leftSide.lineup}
          slotsMap={leftSide.slotsMap}
          attackDirection="ltr-attack"
          locale={locale}
          highlightedPlayerIds={highlightedPlayerIds}
        />

        <HorizontalPitchTeamHalf
          team={rightSide.team}
          lineup={rightSide.lineup}
          slotsMap={rightSide.slotsMap}
          attackDirection="rtl-attack"
          locale={locale}
          highlightedPlayerIds={highlightedPlayerIds}
        />
      </div>
    </div>
  );
}

function PendingClubLineupCard({
  team,
  locale,
  compact,
}: {
  team: EditorialClubBadge;
  locale: Locale;
  compact: boolean;
}) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;
  const visual = getClubManagerVisual(team.shortName);
  const clubLabel = clubDisplayName(
    { name: team.nameEn, shortName: team.shortName, nameAr: team.nameAr },
    locale,
    dict
  );

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-white shadow-xs">
      <div
        className={cn(
          "relative flex items-center gap-2 overflow-hidden border-b border-white/15 px-3 py-2.5 text-white",
          visual.gradientClass
        )}
      >
        <div aria-hidden="true" className="lineup-club-header-scrim" />
        <div className="press-card-crest-halo relative z-10 flex size-7.5 shrink-0 items-center justify-center rounded-full p-1">
          <TeamBadge
            code={team.code}
            shortName={team.shortName}
            className="size-5.5 object-contain"
          />
        </div>
        <p className="relative z-10 truncate font-heading text-sm font-extrabold text-white">
          {clubLabel}
        </p>
      </div>

      <div
        className={cn(
          "flex flex-1 flex-col items-center justify-center gap-2 bg-slate-50/70 px-5 text-center",
          compact ? "min-h-48 py-8" : "min-h-60 py-10"
        )}
      >
        <span className="inline-flex size-10 items-center justify-center rounded-full bg-slate-200/80 text-slate-500">
          <Clock aria-hidden="true" className="size-5" />
        </span>
        <p className="font-heading text-sm font-bold text-navy">
          {copy.pendingLineupTitle}
        </p>
        <p className="max-w-xs text-xs leading-relaxed text-slate-500">
          {format(copy.pendingLineupBody, { club: clubLabel })}
        </p>
      </div>
    </div>
  );
}

/**
 * Match-by-Match Home vs Away Predicted Lineups View:
 * - Mobile (`< lg`): Clean segmented club switcher above one full-width vertical tactical pitch.
 * - Desktop (`lg+`): Unified wide horizontal full-pitch matchup (`Home vs Away` facing each other across the halfway line).
 */
export function MatchLineupsView({
  homeTeam,
  awayTeam,
  homeLineup,
  awayLineup,
  locale,
  kickoffTime = null,
  preferredSide = null,
  highlightedPlayerIds,
  showMatchBar = true,
  compact = false,
}: {
  homeTeam: EditorialClubBadge;
  awayTeam: EditorialClubBadge;
  homeLineup: PublicPredictedLineup | null;
  awayLineup: PublicPredictedLineup | null;
  locale: Locale;
  kickoffTime?: string | null;
  /** When filtering by club or searching a player, auto-focus that side on mobile. */
  preferredSide?: "home" | "away" | null;
  highlightedPlayerIds?: ReadonlySet<number>;
  /** Hide outer match title bar when embedded inside an already-labeled `/fixtures` row. */
  showMatchBar?: boolean;
  compact?: boolean;
}) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;

  const defaultSide: "home" | "away" =
    preferredSide ?? (!homeLineup && awayLineup ? "away" : "home");

  const [manualSide, setManualSide] = useState<"home" | "away" | null>(null);
  const [syncedPreferred, setSyncedPreferred] = useState(preferredSide);
  if (syncedPreferred !== preferredSide) {
    setSyncedPreferred(preferredSide);
    setManualSide(null);
  }

  const activeMobileSide = manualSide ?? defaultSide;

  const homeSlotsMap = useMemo(() => buildSlotsMap(homeLineup), [homeLineup]);
  const awaySlotsMap = useMemo(() => buildSlotsMap(awayLineup), [awayLineup]);
  const homeDoctorNote = resolveLocalizedDoctorNote(homeLineup, locale);
  const awayDoctorNote = resolveLocalizedDoctorNote(awayLineup, locale);

  const homeLabel = clubDisplayName(
    {
      name: homeTeam.nameEn,
      shortName: homeTeam.shortName,
      nameAr: homeTeam.nameAr,
    },
    locale,
    dict
  );
  const awayLabel = clubDisplayName(
    {
      name: awayTeam.nameEn,
      shortName: awayTeam.shortName,
      nameAr: awayTeam.nameAr,
    },
    locale,
    dict
  );
  const homeCompactLabel = clubCompactName(
    {
      name: homeTeam.nameEn,
      shortName: homeTeam.shortName,
      nameAr: homeTeam.nameAr,
    },
    locale,
    dict
  );
  const awayCompactLabel = clubCompactName(
    {
      name: awayTeam.nameEn,
      shortName: awayTeam.shortName,
      nameAr: awayTeam.nameAr,
    },
    locale,
    dict
  );

  return (
    <article
      className={cn(
        "lineup-card-cv overflow-hidden rounded-2xl",
        showMatchBar && "lineup-match-card"
      )}
    >
      {/* Optional Match Broadcast Bar */}
      {showMatchBar ? (
        <header className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-navy px-3.5 py-2.5 text-white sm:px-5 sm:py-3">
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 text-end">
            <span className="truncate font-heading text-xs font-extrabold text-white sm:text-sm">
              {homeLabel}
            </span>
            <TeamBadge
              code={homeTeam.code}
              shortName={homeTeam.shortName}
              className="size-6 shrink-0 object-contain sm:size-7"
            />
          </div>

          <div className="flex shrink-0 flex-col items-center px-1.5 sm:px-3">
            {kickoffTime ? (
              <LocalTime
                iso={kickoffTime}
                locale={locale}
                variant="time"
                className="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 font-heading text-chip-name font-extrabold text-pitch tabular-nums sm:text-xs"
              />
            ) : (
              <span className="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 font-heading text-chip-gw font-bold text-white/75">
                {copy.tbdTime}
              </span>
            )}
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-start gap-2 text-start">
            <TeamBadge
              code={awayTeam.code}
              shortName={awayTeam.shortName}
              className="size-6 shrink-0 object-contain sm:size-7"
            />
            <span className="truncate font-heading text-xs font-extrabold text-white sm:text-sm">
              {awayLabel}
            </span>
          </div>
        </header>
      ) : null}

      <div className={cn(showMatchBar ? "p-2.5 sm:p-4" : "")}>
        {/* Mobile (`< lg`) Tactile 2-Team Switcher */}
        <div className="mb-2.5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100/90 p-1 lg:hidden">
          <button
            type="button"
            onClick={() => setManualSide("home")}
            className={cn(
              "flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-extrabold transition-all sm:gap-1.5 sm:px-2",
              activeMobileSide === "home"
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            <TeamBadge
              code={homeTeam.code}
              shortName={homeTeam.shortName}
              className="size-4.5 shrink-0 object-contain"
            />
            <span
              className={cn(
                "truncate sm:hidden",
                locale === "ar" && "text-chart-axis"
              )}
            >
              {homeCompactLabel}
            </span>
            <span className="hidden truncate sm:inline">{homeLabel}</span>
            {homeDoctorNote && activeMobileSide !== "home" ? (
              <span
                aria-hidden="true"
                className="lineup-siren-icon shrink-0 text-micro"
              >
                🚨
              </span>
            ) : null}
            {homeLineup ? (
              <span
                dir="ltr"
                className={cn(
                  "shrink-0 rounded px-1 py-0.5 font-heading text-chip-gw font-black tabular-nums",
                  activeMobileSide === "home"
                    ? "bg-pitch/20 text-pitch"
                    : "bg-slate-200 text-slate-600"
                )}
              >
                {homeLineup.formation}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setManualSide("away")}
            className={cn(
              "flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-xs font-extrabold transition-all sm:gap-1.5 sm:px-2",
              activeMobileSide === "away"
                ? "bg-navy text-white shadow-xs"
                : "text-slate-600 hover:text-navy"
            )}
          >
            <TeamBadge
              code={awayTeam.code}
              shortName={awayTeam.shortName}
              className="size-4.5 shrink-0 object-contain"
            />
            <span
              className={cn(
                "truncate sm:hidden",
                locale === "ar" && "text-chart-axis"
              )}
            >
              {awayCompactLabel}
            </span>
            <span className="hidden truncate sm:inline">{awayLabel}</span>
            {awayDoctorNote && activeMobileSide !== "away" ? (
              <span
                aria-hidden="true"
                className="lineup-siren-icon shrink-0 text-micro"
              >
                🚨
              </span>
            ) : null}
            {awayLineup ? (
              <span
                dir="ltr"
                className={cn(
                  "shrink-0 rounded px-1 py-0.5 font-heading text-chip-gw font-black tabular-nums",
                  activeMobileSide === "away"
                    ? "bg-pitch/20 text-pitch"
                    : "bg-slate-200 text-slate-600"
                )}
              >
                {awayLineup.formation}
              </span>
            ) : null}
          </button>
        </div>

        {/* Mobile Single Active Pitch (`< lg`) — hide duplicate club/formation header since the switcher above shows both */}
        <div className="lg:hidden">
          {activeMobileSide === "home" ? (
            homeLineup ? (
              <ClubLineupPitch
                team={homeTeam}
                formation={homeLineup.formation}
                slotsMap={homeSlotsMap}
                locale={locale}
                updatedAt={homeLineup.updatedAt}
                hideHeader
                compact={compact}
                highlightedPlayerIds={highlightedPlayerIds}
                topCornerSlot={
                  homeDoctorNote ? (
                    <DoctorNotesCornerPopover
                      team={homeTeam}
                      note={homeDoctorNote}
                      locale={locale}
                      align="start"
                    />
                  ) : undefined
                }
              />
            ) : (
              <PendingClubLineupCard
                team={homeTeam}
                locale={locale}
                compact={compact}
              />
            )
          ) : awayLineup ? (
            <ClubLineupPitch
              team={awayTeam}
              formation={awayLineup.formation}
              slotsMap={awaySlotsMap}
              locale={locale}
              updatedAt={awayLineup.updatedAt}
              hideHeader
              compact={compact}
              highlightedPlayerIds={highlightedPlayerIds}
              topCornerSlot={
                awayDoctorNote ? (
                  <DoctorNotesCornerPopover
                    team={awayTeam}
                    note={awayDoctorNote}
                    locale={locale}
                    align="start"
                  />
                ) : undefined
              }
            />
          ) : (
            <PendingClubLineupCard
              team={awayTeam}
              locale={locale}
              compact={compact}
            />
          )}
        </div>

        {/* Desktop Unified Facing Full-Pitch Matchup (`lg+`) */}
        <div className="hidden lg:block">
          <UnifiedHorizontalMatchPitch
            homeTeam={homeTeam}
            awayTeam={awayTeam}
            homeLineup={homeLineup}
            awayLineup={awayLineup}
            homeSlotsMap={homeSlotsMap}
            awaySlotsMap={awaySlotsMap}
            locale={locale}
            highlightedPlayerIds={highlightedPlayerIds}
          />
        </div>
      </div>
    </article>
  );
}
