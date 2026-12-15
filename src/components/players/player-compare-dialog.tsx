"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { PlayerImage } from "@/components/player-image";
import { FixtureStrip } from "@/components/players/fixture-strip";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { SaveCompareImageDialog } from "@/components/players/save-compare-image-dialog";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import {
  formatPlayerClubName,
  formatPlayerDisplayName,
  normalizeSearchToken,
  playerArabicFallback,
} from "@/lib/player-names";
import type { NextFixture, PlayerBoardItem } from "@/lib/player-types";
import { cn } from "@/lib/utils";

type RadarAxis = {
  label: string;
  normA: number;
  normB: number;
};

type BoardBenchmarks = {
  maxPoints: number;
  maxMinutes: number;
  maxBonus: number;
  maxSaves: number;
  maxCleanSheets: number;
};

type MobileCompareTab = "radar" | "stats" | "fixtures";

function clampRatio(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0.08;
  return Math.min(1, Math.max(0.08, value / max));
}

function getSetPieceRoles(
  row: Pick<
    PlayerBoardItem,
    "penaltiesOrder" | "cornersOrder" | "freekicksOrder"
  >,
  copy: Dictionary["players"]
): string[] {
  const roles: string[] = [];
  if (row.penaltiesOrder === 1) roles.push(copy.tags.penaltiesFirst);
  else if (row.penaltiesOrder === 2) roles.push(copy.tags.penaltiesSecond);
  if (row.cornersOrder === 1) roles.push(copy.tags.corners);
  if (row.freekicksOrder === 1) roles.push(copy.tags.freekicks);
  return roles;
}

/**
 * Dedicated Set-Pieces Comparison Bar placed OUTSIDE and DIRECTLY BELOW the two
 * player cards (above Radar / Statistics / Next 5) so card rows stay 100% locked
 * in identical positions regardless of how many set pieces each player takes.
 */
function SetPiecesComparisonBar({
  playerA,
  playerB,
  locale,
}: {
  playerA: PlayerBoardItem;
  playerB: PlayerBoardItem;
  locale: Locale;
}) {
  const copy = getDictionary(locale).players;
  const rolesA = getSetPieceRoles(playerA, copy);
  const rolesB = getSetPieceRoles(playerB, copy);

  return (
    <div className="mt-2.5 rounded-2xl border border-white/12 bg-navy-deep/75 px-3 py-2 text-white sm:mt-3 sm:px-4 sm:py-2.5">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        {/* Player A Duties (Start — aligned directly under Player A's card) */}
        <div className="flex flex-wrap items-center justify-start gap-1">
          {rolesA.length > 0 ? (
            rolesA.map((role) => (
              <span
                key={role}
                className="rounded-md border border-gold/40 bg-gold/15 px-1.5 py-0.5 text-chip-gw font-extrabold text-gold sm:px-2"
              >
                {role}
              </span>
            ))
          ) : (
            <span className="text-chip-gw font-semibold text-white/45 sm:text-chart-axis">
              {copy.compare.noSetPieces}
            </span>
          )}
        </div>

        {/* Center Section Label */}
        <span className="rounded-lg border border-white/10 bg-white/6 px-2 py-0.5 text-center text-chip-gw font-extrabold whitespace-nowrap text-white/75 sm:px-2.5 sm:text-chart-axis">
          {copy.compare.setPiecesLabel}
        </span>

        {/* Player B Duties (End — aligned directly under Player B's card) */}
        <div className="flex flex-wrap items-center justify-end gap-1">
          {rolesB.length > 0 ? (
            rolesB.map((role) => (
              <span
                key={role}
                className="rounded-md border border-gold/40 bg-gold/15 px-1.5 py-0.5 text-chip-gw font-extrabold text-gold sm:px-2"
              >
                {role}
              </span>
            ))
          ) : (
            <span className="text-chip-gw font-semibold text-white/45 sm:text-chart-axis">
              {copy.compare.noSetPieces}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function HexagonRadarSvg({
  axes,
  nameA,
  nameB,
  embedded = false,
}: {
  axes: RadarAxis[];
  nameA: string;
  nameB: string;
  embedded?: boolean;
}) {
  const cx = 180;
  const cy = 144;
  const radius = 84;
  const labelRadius = 113;
  const rings = [0.25, 0.5, 0.75, 1];

  function vertex(index: number, scale: number): { x: number; y: number } {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / 6;
    return {
      x: Math.round((cx + Math.cos(angle) * radius * scale) * 100) / 100,
      y: Math.round((cy + Math.sin(angle) * radius * scale) * 100) / 100,
    };
  }

  function labelPos(index: number): {
    x: number;
    y: number;
    anchor: "start" | "middle" | "end";
  } {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / 6;
    const x = Math.round((cx + Math.cos(angle) * labelRadius) * 100) / 100;
    const y = Math.round((cy + Math.sin(angle) * labelRadius) * 100) / 100;
    const cos = Math.cos(angle);
    const anchor =
      Math.abs(cos) < 0.25 ? "middle" : cos > 0 ? "start" : "end";
    return { x, y, anchor };
  }

  function polygonPoints(values: number[]): string {
    return values
      .map((val, idx) => {
        const pt = vertex(idx, val);
        return `${pt.x},${pt.y}`;
      })
      .join(" ");
  }

  const polyA = polygonPoints(axes.map((a) => a.normA));
  const polyB = polygonPoints(axes.map((a) => a.normB));

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl text-white",
        embedded
          ? "h-full border border-white/14 bg-navy-deep/65 px-3 py-3"
          : "player-card-stage border border-white/12 px-3 py-4"
      )}
    >
      <div className="mb-1 flex flex-wrap items-center justify-center gap-4 text-xs font-bold">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-full bg-pitch" />
          <span dir="ltr" className="text-white">
            {nameA}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-full bg-sky-bright"
          />
          <span dir="ltr" className="text-white">
            {nameB}
          </span>
        </span>
      </div>

      <svg
        viewBox="0 0 360 288"
        className={cn(
          "h-auto w-full overflow-visible",
          embedded
            ? "max-w-[var(--players-radar-compact)]"
            : "max-w-[var(--players-radar-size)]"
        )}
        role="img"
        aria-label={`${nameA} - ${nameB}`}
      >
        {rings.map((ring) => (
          <polygon
            key={ring}
            points={polygonPoints([ring, ring, ring, ring, ring, ring])}
            fill="none"
            stroke="var(--color-white)"
            strokeOpacity={ring === 1 ? 0.24 : 0.11}
            strokeWidth={ring === 1 ? 1.25 : 1}
          />
        ))}

        {axes.map((_, idx) => {
          const outer = vertex(idx, 1);
          return (
            <line
              key={idx}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke="var(--color-white)"
              strokeOpacity={0.14}
              strokeWidth={1}
            />
          );
        })}

        <g className="animate-radar-poly-b">
          <polygon
            points={polyB}
            fill="var(--color-sky-bright)"
            fillOpacity={0.22}
            stroke="var(--color-sky-bright)"
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          {axes.map((axis, idx) => {
            const pt = vertex(idx, axis.normB);
            return (
              <circle
                key={idx}
                cx={pt.x}
                cy={pt.y}
                r={3.5}
                fill="var(--color-sky-bright)"
              />
            );
          })}
        </g>

        <g className="animate-radar-poly-a">
          <polygon
            points={polyA}
            fill="var(--color-pitch)"
            fillOpacity={0.26}
            stroke="var(--color-pitch)"
            strokeWidth={2.4}
            strokeLinejoin="round"
          />
          {axes.map((axis, idx) => {
            const pt = vertex(idx, axis.normA);
            return (
              <circle
                key={idx}
                cx={pt.x}
                cy={pt.y}
                r={3.8}
                fill="var(--color-pitch)"
              />
            );
          })}
        </g>

        {axes.map((axis, idx) => {
          const pos = labelPos(idx);
          return (
            <text
              key={axis.label}
              x={pos.x}
              y={pos.y}
              textAnchor={pos.anchor}
              dominantBaseline="middle"
              fill="var(--color-white)"
              fillOpacity={0.9}
              className="text-chart-axis font-sans font-bold"
            >
              {axis.label}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

function DualStatRow({
  label,
  displayA,
  displayB,
  numA,
  numB,
  lowerIsBetter = false,
  isArabic = false,
}: {
  label: string;
  displayA: string;
  displayB: string;
  numA: number;
  numB: number;
  lowerIsBetter?: boolean;
  isArabic?: boolean;
}) {
  const aWins = lowerIsBetter ? numA < numB : numA > numB;
  const bWins = lowerIsBetter ? numB < numA : numB > numA;
  const total = numA + numB;
  const pctA =
    total > 0 ? Math.min(92, Math.max(8, Math.round((numA / total) * 100))) : 50;
  const pctB = 100 - pctA;

  return (
    <div className="flex flex-col gap-1.5 py-2">
      <div className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-2 text-xs sm:text-sm">
        <span
          className={cn(
            "text-start font-heading tabular-nums sm:text-base",
            isArabic ? "text-xs" : "text-sm",
            aWins ? "font-extrabold text-pitch-strong" : "font-bold text-navy/80"
          )}
        >
          <bdi dir="ltr">{displayA}</bdi>
        </span>

        <span
          className={cn(
            "text-center font-bold text-muted-foreground sm:text-xs",
            isArabic ? "text-chart-axis" : "text-xs"
          )}
        >
          {label}
        </span>

        <span
          className={cn(
            "text-end font-heading tabular-nums sm:text-base",
            isArabic ? "text-xs" : "text-sm",
            bWins ? "font-extrabold text-sky-strong" : "font-bold text-navy/80"
          )}
        >
          <bdi dir="ltr">{displayB}</bdi>
        </span>
      </div>

      <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full transition-all duration-300",
            aWins ? "bg-pitch-strong" : "bg-slate-300"
          )}
          style={{ width: `${pctA}%` }}
        />
        <div className="w-0.5 shrink-0 bg-card" />
        <div
          className={cn(
            "h-full transition-all duration-300",
            bWins ? "bg-sky-strong" : "bg-slate-300"
          )}
          style={{ width: `${pctB}%` }}
        />
      </div>
    </div>
  );
}

function StatsBreakdownCard({
  playerA,
  playerB,
  priceA,
  priceB,
  bothKeepers,
  locale,
}: {
  playerA: PlayerBoardItem;
  playerB: PlayerBoardItem;
  priceA: string;
  priceB: string;
  bothKeepers: boolean;
  locale: Locale;
}) {
  const copy = getDictionary(locale).players;
  const isArabic = locale === "ar";
  const giA = (playerA.goalsScored ?? 0) + (playerA.assists ?? 0);
  const giB = (playerB.goalsScored ?? 0) + (playerB.assists ?? 0);

  return (
    <div className="divide-y divide-border/70 rounded-2xl border border-border bg-muted/20 px-3.5 py-1.5 sm:px-4">
      <DualStatRow
        label={copy.compare.metrics.price}
        displayA={priceA}
        displayB={priceB}
        numA={playerA.nowCost}
        numB={playerB.nowCost}
        lowerIsBetter
        isArabic={isArabic}
      />
      <DualStatRow
        label={copy.compare.metrics.totalPoints}
        displayA={String(playerA.totalPoints)}
        displayB={String(playerB.totalPoints)}
        numA={playerA.totalPoints}
        numB={playerB.totalPoints}
        isArabic={isArabic}
      />
      <DualStatRow
        label={copy.compare.metrics.form}
        displayA={(playerA.form ?? 0).toFixed(1)}
        displayB={(playerB.form ?? 0).toFixed(1)}
        numA={playerA.form ?? 0}
        numB={playerB.form ?? 0}
        isArabic={isArabic}
      />
      <DualStatRow
        label={copy.compare.metrics.minutes}
        displayA={String(playerA.minutes)}
        displayB={String(playerB.minutes)}
        numA={playerA.minutes}
        numB={playerB.minutes}
        isArabic={isArabic}
      />
      {bothKeepers ? (
        <>
          <DualStatRow
            label={copy.compare.metrics.cleanSheets}
            displayA={String(playerA.cleanSheets ?? 0)}
            displayB={String(playerB.cleanSheets ?? 0)}
            numA={playerA.cleanSheets ?? 0}
            numB={playerB.cleanSheets ?? 0}
            isArabic={isArabic}
          />
          <DualStatRow
            label={copy.compare.metrics.savesPer90}
            displayA={(playerA.savesPer90 ?? 0).toFixed(1)}
            displayB={(playerB.savesPer90 ?? 0).toFixed(1)}
            numA={playerA.savesPer90 ?? 0}
            numB={playerB.savesPer90 ?? 0}
            isArabic={isArabic}
          />
        </>
      ) : (
        <>
          <DualStatRow
            label={copy.compare.metrics.goalInvolvements}
            displayA={`${giA} (${playerA.goalsScored ?? 0}+${playerA.assists ?? 0})`}
            displayB={`${giB} (${playerB.goalsScored ?? 0}+${playerB.assists ?? 0})`}
            numA={giA}
            numB={giB}
            isArabic={isArabic}
          />
          <DualStatRow
            label={copy.compare.metrics.xgiPer90}
            displayA={(playerA.xgiPer90 ?? 0).toFixed(2)}
            displayB={(playerB.xgiPer90 ?? 0).toFixed(2)}
            numA={playerA.xgiPer90 ?? 0}
            numB={playerB.xgiPer90 ?? 0}
            isArabic={isArabic}
          />
          <DualStatRow
            label={copy.compare.metrics.defconPer90}
            displayA={(playerA.defconPer90 ?? 0).toFixed(1)}
            displayB={(playerB.defconPer90 ?? 0).toFixed(1)}
            numA={playerA.defconPer90 ?? 0}
            numB={playerB.defconPer90 ?? 0}
            isArabic={isArabic}
          />
        </>
      )}
      <DualStatRow
        label={copy.compare.metrics.bonus}
        displayA={String(playerA.bonus ?? 0)}
        displayB={String(playerB.bonus ?? 0)}
        numA={playerA.bonus ?? 0}
        numB={playerB.bonus ?? 0}
        isArabic={isArabic}
      />
      <DualStatRow
        label={copy.compare.metrics.valueSeason}
        displayA={(playerA.valueSeason ?? 0).toFixed(1)}
        displayB={(playerB.valueSeason ?? 0).toFixed(1)}
        numA={playerA.valueSeason ?? 0}
        numB={playerB.valueSeason ?? 0}
        isArabic={isArabic}
      />
    </div>
  );
}

/**
 * Vertical Fixtures Column with synchronized collapsible menu for fixtures beyond
 * the initial `Next 5` (`GW +6` through `GW +15`).
 */
function VerticalFixturesColumn({
  player,
  name,
  side,
  allFixtures,
  expanded,
  onToggleExpand,
  showInlineToggle = true,
  locale,
}: {
  player: PlayerBoardItem;
  name: string;
  side: "a" | "b";
  allFixtures: NextFixture[];
  expanded: boolean;
  onToggleExpand: () => void;
  showInlineToggle?: boolean;
  locale: Locale;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const firstFive = allFixtures.slice(0, 5);
  const extraFixtures = allFixtures.slice(5);

  function renderFixtureRow(fix: NextFixture) {
    return (
      <div
        key={fix.fixtureId}
        className="flex items-center justify-between gap-1.5 rounded-xl border border-border/80 bg-card px-2 py-1.5 shadow-2xs sm:px-3 sm:py-2"
      >
        <span className="text-chip-gw font-bold whitespace-nowrap text-muted-foreground tabular-nums sm:text-xs">
          {format(copy.compare.gwCompact, {
            gw: fix.gameweekId,
          })}
        </span>

        <FdrChip
          opponent={fix.opponent.shortName}
          suffix={
            fix.isHome ? copy.fixtures.homeBadge : copy.fixtures.awayBadge
          }
          difficulty={fix.difficulty}
          label={format(copy.fixtures.difficulty, {
            level: fix.difficulty ?? "?",
          })}
        />
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-muted/20 p-2.5 sm:p-3.5">
      <div className="mb-2.5 flex min-w-0 items-center gap-1.5">
        <span
          aria-hidden="true"
          className={cn(
            "size-2 shrink-0 rounded-full",
            side === "a" ? "bg-pitch-strong" : "bg-sky-strong"
          )}
        />
        <TeamBadge
          code={player.team.code}
          shortName={player.team.shortName}
          className="size-4 shrink-0"
        />
        <h4 className="min-w-0 flex-1 text-start font-sans text-xs font-extrabold leading-tight break-words text-navy sm:text-sm">
          <bdi dir="ltr">{format(copy.compare.playerFixturesTitle, { name })}</bdi>
        </h4>
      </div>

      {firstFive.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          {copy.fixtures.empty}
        </p>
      ) : (
        <div>
          <div className="space-y-1.5 sm:space-y-2">
            {firstFive.map(renderFixtureRow)}
          </div>

          {extraFixtures.length > 0 ? (
            <>
              <div
                data-state={expanded ? "open" : "closed"}
                className="fixture-accordion"
              >
                <div className="fixture-accordion-inner">
                  <div className="space-y-1.5 pt-1.5 sm:space-y-2 sm:pt-2">
                    {extraFixtures.map(renderFixtureRow)}
                  </div>
                </div>
              </div>

              {showInlineToggle ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={onToggleExpand}
                  className="mt-2.5 inline-flex min-h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-1.5 text-chart-axis font-bold text-sky-strong transition-colors hover:bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:text-xs"
                >
                  <span>
                    {expanded
                      ? copy.compare.fewerFixtures
                      : format(copy.compare.moreFixtures, {
                          count: extraFixtures.length,
                        })}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 shrink-0 transition-transform duration-200",
                      expanded && "rotate-180"
                    )}
                  />
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * Interactive Player Slot inside the Comparison Modal:
 * - Top-aligned (`justify-start`) data rows so Club/Pos, Name, and 2x2 KPIs sit
 *   at the exact same Y-coordinates across both cards.
 * - Any injury/doubt badge sits underneath the metrics (`تحتهم`) so it never
 *   shifts or clips the player's name.
 */
function CompareSlotCard({
  side,
  slotTitle,
  selectedPlayer,
  excludedId,
  rows,
  locale,
  editing,
  onEditingChange,
  showNext3 = false,
  compactMobileSelected = false,
  onSelect,
}: {
  side: "a" | "b";
  slotTitle: string;
  selectedPlayer: PlayerBoardItem | null;
  excludedId: number | null;
  rows: PlayerBoardItem[];
  locale: Locale;
  editing: boolean;
  onEditingChange: (next: boolean) => void;
  showNext3?: boolean;
  compactMobileSelected?: boolean;
  onSelect: (playerId: number | null) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const notAvailable = dictionary.common.notAvailable;

  const [search, setSearch] = useState("");
  const isSearching = selectedPlayer === null || editing;

  const candidates = useMemo(() => {
    if (!isSearching) return [];
    const token = normalizeSearchToken(search);
    const arClubs = dictionary.settings.clubs as Record<string, string>;
    const base = rows
      .filter((r) => r.id !== excludedId)
      .sort(
        (a, b) =>
          b.totalPoints - a.totalPoints ||
          (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0)
      );

    if (!token) return base.slice(0, 12);

    return base
      .filter((row) => {
        const hay = [
          row.webName,
          row.firstName,
          row.secondName,
          row.webNameAr,
          playerArabicFallback(row.webName, row.webNameAr),
          row.team.name,
          row.team.shortName,
          arClubs[row.team.shortName],
        ]
          .filter((val): val is string => typeof val === "string" && val.length > 0)
          .map(normalizeSearchToken)
          .join(" ");
        return hay.includes(token);
      })
      .slice(0, 20);
  }, [isSearching, search, rows, excludedId, dictionary]);

  if (!isSearching && selectedPlayer) {
    const pName = formatPlayerDisplayName(selectedPlayer, locale);
    const pClub = formatPlayerClubName(selectedPlayer.team, true);
    const pPrice = format(copy.priceFormat, {
      value: (selectedPlayer.nowCost / 10).toFixed(1),
    });
    const pForm =
      selectedPlayer.form === null
        ? notAvailable
        : selectedPlayer.form.toFixed(1);
    const pOwn =
      selectedPlayer.selectedByPercent === null
        ? notAvailable
        : `${selectedPlayer.selectedByPercent.toFixed(1)}%`;

    if (compactMobileSelected) {
      return (
        <div
          className={cn(
            "flex items-center justify-between gap-2.5 rounded-2xl border bg-navy-deep/65 px-3 py-2.5 text-white",
            side === "a" ? "border-pitch/55" : "border-sky-bright/55"
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="size-12 shrink-0 overflow-hidden rounded-xl border border-white/15 bg-white/10">
              <PlayerImage
                code={selectedPlayer.code}
                alt=""
                size={110}
                className="player-avatar-face-zoom size-full object-cover object-top"
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <TeamBadge
                  code={selectedPlayer.team.code}
                  shortName={selectedPlayer.team.shortName}
                  className="size-3.5 shrink-0"
                />
                <span
                  dir="ltr"
                  className="shrink-0 text-xs font-extrabold text-white/85"
                >
                  {pClub}
                </span>
                <PositionBadge
                  positionId={selectedPlayer.position.id}
                  label={selectedPlayer.position.shortName}
                  locale={locale}
                  className="text-chip-gw px-1.5 py-0"
                />
              </div>

              <p className="mt-0.5 text-start font-sans text-sm font-extrabold leading-tight text-white">
                <bdi dir="ltr">{pName}</bdi>
              </p>

              <div className="mt-0.5 flex items-center gap-2">
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 font-heading text-xs font-extrabold tabular-nums text-navy",
                    side === "a" ? "bg-pitch" : "bg-sky-bright"
                  )}
                >
                  {selectedPlayer.totalPoints} {copy.card.ptsLabel}
                </span>
                <span
                  dir="ltr"
                  className="text-xs font-bold tabular-nums text-white/80"
                >
                  {pPrice}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setSearch("");
              onEditingChange(true);
            }}
            className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-white/18 bg-white/10 px-2.5 py-1 text-chart-axis font-bold text-white/90 transition-colors hover:bg-white/20 outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <RefreshCw aria-hidden="true" className="size-3" />
            <span>{copy.compare.changePlayer}</span>
          </button>
        </div>
      );
    }

    return (
      <div
        className={cn(
          "flex h-full min-h-52 items-stretch justify-between gap-3.5 rounded-2xl border bg-navy-deep/65 p-3.5 text-white",
          side === "a" ? "border-pitch/55" : "border-sky-bright/55"
        )}
      >
        {/* Full-Bleed Zoomed & Shifted Kit Portrait */}
        <div
          className={cn(
            "relative w-[var(--players-slot-photo-w)] shrink-0 self-stretch overflow-hidden rounded-xl border border-white/12",
            side === "a" ? "compare-slot-glow-a" : "compare-slot-glow-b"
          )}
        >
          <PlayerImage
            code={selectedPlayer.code}
            alt=""
            size={500}
            className="compare-slot-portrait-zoom size-full object-cover object-top"
          />
        </div>

        {/* Strictly Top-Aligned Data Stack — Identical Coordinates Across Both Cards */}
        <div className="flex min-w-0 flex-1 flex-col justify-start gap-2.5">
          {/* Row 1: Club + Position + Change */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <TeamBadge
                code={selectedPlayer.team.code}
                shortName={selectedPlayer.team.shortName}
                className="size-4 shrink-0"
              />
              <span
                dir="ltr"
                className="shrink-0 text-xs font-extrabold text-white/90"
              >
                {pClub}
              </span>
              <PositionBadge
                positionId={selectedPlayer.position.id}
                label={selectedPlayer.position.shortName}
                locale={locale}
                className="text-chip-gw shrink-0 px-1.5 py-0.5"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setSearch("");
                onEditingChange(true);
              }}
              className="inline-flex min-h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-white/18 bg-white/10 px-2 py-0.5 text-chip-gw font-bold text-white/90 transition-colors hover:bg-white/20 outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <RefreshCw aria-hidden="true" className="size-2.5" />
              <span>{copy.compare.changePlayer}</span>
            </button>
          </div>

          {/* Row 2: Full Unclipped Player Name (Dedicated Line Above Metrics) */}
          <p
            className={cn(
              "text-start font-sans font-extrabold leading-tight break-words text-white",
              pName.length > 12 ? "text-sm sm:text-base" : "text-base sm:text-lg"
            )}
          >
            <bdi dir="ltr">{pName}</bdi>
          </p>

          {/* Row 3: 2x2 Key FPL Metrics Snapshot */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="rounded-xl border border-white/10 bg-white/6 px-2.5 py-1.5">
              <span className="block text-chip-gw font-semibold text-white/65">
                {copy.compare.slotKpi.points}
              </span>
              <span
                dir="ltr"
                className={cn(
                  "font-heading text-sm font-extrabold tabular-nums sm:text-base",
                  side === "a" ? "text-pitch" : "text-sky-bright"
                )}
              >
                {selectedPlayer.totalPoints}
              </span>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/6 px-2.5 py-1.5">
              <span className="block text-chip-gw font-semibold text-white/65">
                {copy.compare.slotKpi.price}
              </span>
              <span
                dir="ltr"
                className="font-heading text-sm font-extrabold tabular-nums text-white sm:text-base"
              >
                {pPrice}
              </span>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/6 px-2.5 py-1.5">
              <span className="block text-chip-gw font-semibold text-white/65">
                {copy.compare.slotKpi.form}
              </span>
              <span
                dir="ltr"
                className="font-heading text-sm font-extrabold tabular-nums text-white sm:text-base"
              >
                {pForm}
              </span>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/6 px-2.5 py-1.5">
              <span className="block text-chip-gw font-semibold text-white/65">
                {copy.compare.slotKpi.ownership}
              </span>
              <span
                dir="ltr"
                className="font-heading text-sm font-extrabold tabular-nums text-white sm:text-base"
              >
                {pOwn}
              </span>
            </div>
          </div>

          {/* Row 4 (Optional): Injury / Doubt Flag Below Metrics */}
          {selectedPlayer.availability ? (
            <div className="flex items-center">
              <PlayerBadges
                availability={selectedPlayer.availability}
                chanceOfPlaying={selectedPlayer.chanceOfPlaying}
                locale={locale}
              />
            </div>
          ) : null}

          {showNext3 ? (
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/10 pt-2">
              <span className="text-chip-gw font-bold whitespace-nowrap text-white/65">
                {copy.compare.slotKpi.next3}
              </span>
              <FixtureStrip
                fixtures={selectedPlayer.nextFixtures}
                locale={locale}
                limit={3}
                className="justify-end"
              />
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex h-full flex-col gap-2 rounded-2xl border bg-navy-deep/75 p-3 text-white",
        side === "a" ? "border-pitch/45" : "border-sky-bright/45"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "text-xs font-extrabold",
            side === "a" ? "text-pitch" : "text-sky-bright"
          )}
        >
          {slotTitle}
        </span>

        {selectedPlayer ? (
          <button
            type="button"
            onClick={() => onEditingChange(false)}
            className="text-chart-axis cursor-pointer font-bold text-white/70 hover:text-white"
          >
            {dictionary.common.cancel}
          </button>
        ) : null}
      </div>

      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-white/55"
        />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={copy.compare.slotSearchPlaceholder}
          autoComplete="off"
          className="h-9 w-full rounded-xl border border-white/16 bg-white/10 ps-8 pe-8 text-xs font-medium text-white placeholder:text-white/55 outline-none focus-visible:border-sky-bright"
        />
        {search ? (
          <button
            type="button"
            aria-label={copy.search.clear}
            onClick={() => setSearch("")}
            className="absolute inset-y-0 end-0 inline-flex w-8 cursor-pointer items-center justify-center text-white/70 hover:text-white"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        ) : null}
      </div>

      <div className="max-h-44 space-y-1 overflow-y-auto pe-0.5">
        {candidates.map((item) => {
          const itemName = formatPlayerDisplayName(item, locale);
          const itemClub = formatPlayerClubName(item.team, true);
          const itemPrice = format(copy.priceFormat, {
            value: (item.nowCost / 10).toFixed(1),
          });

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onEditingChange(false);
                setSearch("");
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/6 px-2.5 py-1.5 text-start transition-colors hover:border-white/25 hover:bg-white/14 outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-8 shrink-0 overflow-hidden rounded-lg bg-white/15">
                  <PlayerImage
                    code={item.code}
                    alt=""
                    size={110}
                    className="player-avatar-face-zoom size-full object-cover object-top"
                  />
                </span>
                <span className="min-w-0">
                  <span
                    dir="ltr"
                    className="block truncate font-sans text-xs font-bold text-white"
                  >
                    {itemName}
                  </span>
                  <span
                    dir="ltr"
                    className="text-chip-gw flex items-center gap-1 text-white/70"
                  >
                    <TeamBadge
                      code={item.team.code}
                      shortName={item.team.shortName}
                      className="size-3 shrink-0"
                    />
                    <span>{itemClub}</span>
                    <span>· {item.position.shortName}</span>
                  </span>
                </span>
              </span>

              <span className="shrink-0 text-end">
                <span
                  dir="ltr"
                  className="block font-heading text-xs font-extrabold tabular-nums text-white"
                >
                  {itemPrice}
                </span>
                <span className="text-chip-gw font-bold tabular-nums text-pitch">
                  {item.totalPoints} {copy.card.ptsLabel}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Side-by-Side Mobile Duel Card:
 * - Full-height tall portrait on `inline-start` (Right in AR / Left in EN).
 * - Vertically stacked data column on `inline-end`:
 *   Row 1: Club + Position + Swap (`↻`)
 *   Row 2: Player Name (above Points & Price)
 *   Row 3: Points Pill
 *   Row 4: Price
 *   Row 5 (optional): Injury / Doubt badge below without shifting Rows 1–4.
 */
function MobileDuelHeaderCard({
  side,
  player,
  locale,
  onSwap,
}: {
  side: "a" | "b";
  player: PlayerBoardItem;
  locale: Locale;
  onSwap: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;
  const pName = formatPlayerDisplayName(player, locale);
  const pClub = formatPlayerClubName(player.team, true);
  const pPrice = format(copy.priceFormat, {
    value: (player.nowCost / 10).toFixed(1),
  });

  return (
    <div
      className={cn(
        "flex min-w-0 items-stretch gap-2 rounded-2xl border bg-navy-deep/70 p-2 text-white sm:gap-2.5 sm:p-2.5",
        side === "a" ? "border-pitch/55" : "border-sky-bright/55"
      )}
    >
      {/* Tall Full-Height Portrait Column */}
      <div
        className={cn(
          "relative min-h-28 w-[var(--players-mobile-duel-photo-w)] shrink-0 self-stretch overflow-hidden rounded-xl border border-white/12 sm:w-16",
          side === "a" ? "compare-slot-glow-a" : "compare-slot-glow-b"
        )}
      >
        <PlayerImage
          code={player.code}
          alt=""
          size={110}
          className="size-full origin-top scale-115 object-cover object-top"
        />
      </div>

      {/* Vertically Aligned Data Stack */}
      <div className="flex min-w-0 flex-1 flex-col items-start justify-start gap-1">
        {/* Row 1: Club + Swap Button (Guaranteed Zero Overlap) */}
        <div className="flex w-full items-center justify-between gap-1">
          <div className="flex min-w-0 items-center gap-1">
            <TeamBadge
              code={player.team.code}
              shortName={player.team.shortName}
              className="size-3.5 shrink-0"
            />
            <span
              dir="ltr"
              className="shrink-0 text-chart-axis font-extrabold text-white/90"
            >
              {pClub}
            </span>
          </div>

          <button
            type="button"
            onClick={onSwap}
            aria-label={copy.compare.changePlayer}
            title={copy.compare.changePlayer}
            className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-white/10 text-white/85 transition-colors hover:bg-white/20 outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <RefreshCw aria-hidden="true" className="size-3" />
          </button>
        </div>

        {/* Row 2: Position Pill (Dedicated Row Beneath Club) */}
        <PositionBadge
          positionId={player.position.id}
          label={player.position.shortName}
          locale={locale}
          className="text-chip-gw px-1.5 py-0"
        />

        {/* Row 3: Player Name (Above Points & Price) */}
        <p
          className={cn(
            "w-full text-start font-sans font-extrabold leading-tight break-words text-white",
            pName.length > 10 ? "text-chip-name sm:text-sm" : "text-xs sm:text-sm"
          )}
        >
          <bdi dir="ltr">{pName}</bdi>
        </p>

        {/* Row 3: Points Pill */}
        <span
          className={cn(
            "inline-flex items-center rounded-md px-1.5 py-0.5 font-heading text-chart-axis font-extrabold tabular-nums text-navy",
            side === "a" ? "bg-pitch" : "bg-sky-bright"
          )}
        >
          {player.totalPoints} {copy.card.ptsLabel}
        </span>

        {/* Row 4: Price (Directly Beneath Points) */}
        <span
          dir="ltr"
          className="font-heading text-xs font-extrabold tabular-nums text-white/90"
        >
          {pPrice}
        </span>

        {/* Row 5 (Optional): Availability Flag Below All Core Rows */}
        {player.availability ? (
          <div className="pt-0.5">
            <PlayerBadges
              availability={player.availability}
              chanceOfPlaying={player.chanceOfPlaying}
              locale={locale}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Floating Stadium Compare Dock:
 * - 1 player selected: hides premature `Compare Now` CTA and shows a tappable
 *   dashed `+` second-player slot + full unclipped prompt in EN & AR.
 * - 2 players selected: shows both avatars + compact `Compare Now` + `X` close.
 */
export function CompareDock({
  players,
  locale,
  onOpenModal,
  onRemove,
  onClear,
}: {
  players: PlayerBoardItem[];
  locale: Locale;
  onOpenModal: () => void;
  onRemove: (id: number) => void;
  onClear: () => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;

  if (players.length === 0) return null;

  const first = players[0]!;
  const second = players[1] ?? null;
  const firstName = formatPlayerDisplayName(first, locale);
  const secondName = second ? formatPlayerDisplayName(second, locale) : null;

  return (
    <div className="compare-dock-offset pointer-events-none fixed inset-x-0 z-40 flex justify-center px-3">
      <div className="compare-dock-shell animate-auth-enter pointer-events-auto flex w-full max-w-lg items-center gap-2 rounded-2xl px-3 py-2 text-white sm:gap-3 sm:px-4 sm:py-2.5">
        {!second ? (
          <>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <div className="relative shrink-0">
                <div className="size-9 overflow-hidden rounded-xl border border-pitch/65 bg-white/10 sm:size-10">
                  <PlayerImage
                    code={first.code}
                    alt=""
                    size={110}
                    className="player-avatar-face-zoom size-full object-cover object-top"
                  />
                </div>
                <button
                  type="button"
                  aria-label={format(copy.compare.removeAria, {
                    name: firstName,
                  })}
                  onClick={() => onRemove(first.id)}
                  className="absolute -end-1 -top-1 flex size-4 cursor-pointer items-center justify-center rounded-full bg-navy-deep text-white ring-1 ring-white/35 hover:bg-danger"
                >
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              </div>

              <ArrowLeftRight
                aria-hidden="true"
                className="size-3.5 shrink-0 text-sky-bright"
              />

              <button
                type="button"
                onClick={onOpenModal}
                aria-label={copy.compare.addSecondAria}
                title={copy.compare.addSecondAria}
                className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-dashed border-sky-bright/60 bg-white/8 text-sky-bright transition-colors hover:bg-sky-bright/15 outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:size-10"
              >
                <Plus aria-hidden="true" className="size-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenModal}
              className="min-w-0 flex-1 cursor-pointer truncate text-start text-chip-name font-bold whitespace-nowrap text-white/90 transition-colors hover:text-sky-bright outline-none focus-visible:underline sm:text-sm"
            >
              {copy.compare.dockOne}
            </button>

            <button
              type="button"
              onClick={onClear}
              aria-label={copy.compare.clear}
              title={copy.compare.clear}
              className="ms-auto inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-white/10 text-white/85 transition-colors hover:border-danger hover:bg-danger hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:size-9"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </>
        ) : (
          <>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {players.map((p, index) => {
                const pName = formatPlayerDisplayName(p, locale);
                return (
                  <div
                    key={p.id}
                    className="flex shrink-0 items-center gap-1.5 sm:gap-2"
                  >
                    {index === 1 ? (
                      <ArrowLeftRight
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-sky-bright"
                      />
                    ) : null}
                    <div className="relative shrink-0">
                      <div
                        className={cn(
                          "size-9 overflow-hidden rounded-xl border bg-white/10 sm:size-10",
                          index === 0
                            ? "border-pitch/65"
                            : "border-sky-bright/65"
                        )}
                      >
                        <PlayerImage
                          code={p.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={format(copy.compare.removeAria, {
                          name: pName,
                        })}
                        onClick={() => onRemove(p.id)}
                        className="absolute -end-1 -top-1 flex size-4 cursor-pointer items-center justify-center rounded-full bg-navy-deep text-white ring-1 ring-white/35 hover:bg-danger"
                      >
                        <X aria-hidden="true" className="size-2.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {secondName ? (
              <p className="hidden min-w-0 flex-1 truncate text-xs font-semibold text-white/90 sm:block sm:text-sm">
                {format(copy.compare.dockTwo, {
                  first: firstName,
                  second: secondName,
                })}
              </p>
            ) : null}

            <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={onOpenModal}
                className="btn-tactile-pitch inline-flex h-8 cursor-pointer items-center justify-center rounded-lg px-2.5 text-chip-name font-extrabold whitespace-nowrap transition-transform active:scale-98 outline-none focus-visible:ring-2 focus-visible:ring-white sm:h-9 sm:rounded-xl sm:px-3.5 sm:text-xs"
              >
                {copy.compare.openModal}
              </button>

              <button
                type="button"
                onClick={onClear}
                aria-label={copy.compare.clear}
                title={copy.compare.clear}
                className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/18 bg-white/10 text-white/85 transition-colors hover:border-danger hover:bg-danger hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:size-9"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Symmetrical Head-to-Head Comparison Modal:
 * - Identical fixed data coordinates across both player cards
 * - Dedicated `SetPiecesComparisonBar` outside & directly below the player cards
 *   (above Radar, Statistics, and Matches)
 * - Synchronized collapsible `More Upcoming Fixtures` accordion beneath `Next 5`
 */
export function PlayerCompareDialog({
  open,
  onOpenChange,
  rows,
  playerA,
  playerB,
  teamFixtures,
  benchmarks,
  locale,
  onSelectSlotA,
  onSelectSlotB,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  rows: PlayerBoardItem[];
  playerA: PlayerBoardItem | null;
  playerB: PlayerBoardItem | null;
  teamFixtures?: Record<number, NextFixture[]>;
  benchmarks: BoardBenchmarks;
  locale: Locale;
  onSelectSlotA: (playerId: number | null) => void;
  onSelectSlotB: (playerId: number | null) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;

  const [editingSlot, setEditingSlot] = useState<"a" | "b" | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileCompareTab>("radar");
  const [expandedFixtures, setExpandedFixtures] = useState(false);

  const nameA = playerA ? formatPlayerDisplayName(playerA, locale) : "";
  const nameB = playerB ? formatPlayerDisplayName(playerB, locale) : "";
  const priceA = playerA
    ? format(copy.priceFormat, { value: (playerA.nowCost / 10).toFixed(1) })
    : "";
  const priceB = playerB
    ? format(copy.priceFormat, { value: (playerB.nowCost / 10).toFixed(1) })
    : "";

  const ready = playerA !== null && playerB !== null;
  const bothKeepers =
    ready && playerA.position.id === 1 && playerB.position.id === 1;

  const fixturesA = ready
    ? (teamFixtures?.[playerA.team.id] ?? playerA.nextFixtures)
    : [];
  const fixturesB = ready
    ? (teamFixtures?.[playerB.team.id] ?? playerB.nextFixtures)
    : [];
  const maxExtraCount = Math.max(
    0,
    fixturesA.length - 5,
    fixturesB.length - 5
  );

  const radarAxes: RadarAxis[] = ready
    ? bothKeepers
      ? [
          {
            label: copy.compare.axes.points,
            normA: clampRatio(playerA.totalPoints, benchmarks.maxPoints),
            normB: clampRatio(playerB.totalPoints, benchmarks.maxPoints),
          },
          {
            label: copy.compare.axes.form,
            normA: clampRatio(playerA.form ?? 0, 10),
            normB: clampRatio(playerB.form ?? 0, 10),
          },
          {
            label: copy.compare.axes.saves,
            normA: clampRatio(playerA.saves ?? 0, benchmarks.maxSaves),
            normB: clampRatio(playerB.saves ?? 0, benchmarks.maxSaves),
          },
          {
            label: copy.compare.axes.cleanSheets,
            normA: clampRatio(
              playerA.cleanSheets ?? 0,
              benchmarks.maxCleanSheets
            ),
            normB: clampRatio(
              playerB.cleanSheets ?? 0,
              benchmarks.maxCleanSheets
            ),
          },
          {
            label: copy.compare.axes.bonus,
            normA: clampRatio(playerA.bonus ?? 0, benchmarks.maxBonus),
            normB: clampRatio(playerB.bonus ?? 0, benchmarks.maxBonus),
          },
          {
            label: copy.compare.axes.minutes,
            normA: clampRatio(playerA.minutes, benchmarks.maxMinutes),
            normB: clampRatio(playerB.minutes, benchmarks.maxMinutes),
          },
        ]
      : [
          {
            label: copy.compare.axes.points,
            normA: clampRatio(playerA.totalPoints, benchmarks.maxPoints),
            normB: clampRatio(playerB.totalPoints, benchmarks.maxPoints),
          },
          {
            label: copy.compare.axes.form,
            normA: clampRatio(playerA.form ?? 0, 10),
            normB: clampRatio(playerB.form ?? 0, 10),
          },
          {
            label: copy.compare.axes.attack,
            normA: clampRatio(playerA.xgiPer90 ?? 0, 1.15),
            normB: clampRatio(playerB.xgiPer90 ?? 0, 1.15),
          },
          {
            label: copy.compare.axes.defense,
            normA: clampRatio(playerA.defconPer90 ?? 0, 12.5),
            normB: clampRatio(playerB.defconPer90 ?? 0, 12.5),
          },
          {
            label: copy.compare.axes.bonus,
            normA: clampRatio(playerA.bonus ?? 0, benchmarks.maxBonus),
            normB: clampRatio(playerB.bonus ?? 0, benchmarks.maxBonus),
          },
          {
            label: copy.compare.axes.minutes,
            normA: clampRatio(playerA.minutes, benchmarks.maxMinutes),
            normB: clampRatio(playerB.minutes, benchmarks.maxMinutes),
          },
        ]
    : [];

  const mobileTabs: Array<{ id: MobileCompareTab; label: string }> = [
    { id: "radar", label: copy.compare.tabs.radar },
    { id: "stats", label: copy.compare.tabs.stats },
    { id: "fixtures", label: copy.compare.tabs.fixtures },
  ];

  function handleDialogOpenChange(next: boolean) {
    if (!next) {
      setEditingSlot(null);
      setExpandedFixtures(false);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-var(--dialog-inset))] flex-col gap-0 overflow-hidden rounded-3xl p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-h-[94dvh] max-sm:max-w-none max-sm:rounded-t-3xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 sm:max-w-[var(--players-compare-width)]"
      >
        {/* Top Modal Header */}
        <div className="bg-pitch-card flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-4 py-3 text-white sm:px-6 sm:py-3.5">
          <DialogTitle className="min-w-0 truncate font-sans text-base font-extrabold text-white sm:text-lg">
            {copy.compare.modalTitle}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {copy.compare.modalTitle}
          </DialogDescription>

          <div className="flex shrink-0 items-center gap-2">
            {ready ? (
              <SaveCompareImageDialog
                playerA={playerA}
                playerB={playerB}
                fixturesA={fixturesA}
                fixturesB={fixturesB}
                locale={locale}
                onNavigateStudio={() => handleDialogOpenChange(false)}
              />
            ) : null}

            <DialogClose className="inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 transition-colors hover:bg-white/20 hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">{dictionary.common.close}</span>
            </DialogClose>
          </div>
        </div>

        {/* Scrollable Comparison Workspace */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-card">
          {/* ===============================================================
             MOBILE / TABLET EXPERIENCE (`< lg`):
             1. Side-by-Side Aligned Duel Cards
             2. Dedicated Set-Pieces Bar (Directly Below Cards)
             3. Zero-Scroll 3-Tab Switcher (`Radar | Statistics | Next 5`)
             =============================================================== */}
          <div className="lg:hidden">
            {ready && editingSlot === null ? (
              <>
                <div className="bg-pitch-card px-3.5 pt-3 pb-3.5 text-white sm:px-5">
                  <div className="grid grid-cols-2 gap-2">
                    <MobileDuelHeaderCard
                      side="a"
                      player={playerA}
                      locale={locale}
                      onSwap={() => setEditingSlot("a")}
                    />
                    <MobileDuelHeaderCard
                      side="b"
                      player={playerB}
                      locale={locale}
                      onSwap={() => setEditingSlot("b")}
                    />
                  </div>

                  {/* Dedicated Set-Pieces Bar Outside & Directly Beneath Cards */}
                  <SetPiecesComparisonBar
                    playerA={playerA}
                    playerB={playerB}
                    locale={locale}
                  />

                  {/* Zero-Scroll 3-Tab Switcher */}
                  <div
                    role="tablist"
                    aria-label={copy.compare.modalTitle}
                    className="mt-2.5 grid grid-cols-3 gap-1 rounded-xl border border-white/12 bg-navy-deep/80 p-1"
                  >
                    {mobileTabs.map((tab) => {
                      const active = mobileTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setMobileTab(tab.id)}
                          className={cn(
                            "inline-flex min-h-8 cursor-pointer items-center justify-center rounded-lg px-1.5 text-chip-name font-extrabold whitespace-nowrap transition-all outline-none focus-visible:ring-2 focus-visible:ring-white sm:px-2 sm:text-xs",
                            active
                              ? "bg-pitch text-navy shadow-2xs"
                              : "text-white/75 hover:text-white"
                          )}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 sm:p-5">
                  {mobileTab === "radar" ? (
                    <HexagonRadarSvg
                      key={`${playerA.id}-${playerB.id}-mobile`}
                      axes={radarAxes}
                      nameA={nameA}
                      nameB={nameB}
                    />
                  ) : null}

                  {mobileTab === "stats" ? (
                    <StatsBreakdownCard
                      playerA={playerA}
                      playerB={playerB}
                      priceA={priceA}
                      priceB={priceB}
                      bothKeepers={bothKeepers}
                      locale={locale}
                    />
                  ) : null}

                  {mobileTab === "fixtures" ? (
                    <div>
                      <div className="grid grid-cols-2 gap-2">
                        <VerticalFixturesColumn
                          player={playerA}
                          name={nameA}
                          side="a"
                          allFixtures={fixturesA}
                          expanded={expandedFixtures}
                          onToggleExpand={() =>
                            setExpandedFixtures((prev) => !prev)
                          }
                          showInlineToggle={false}
                          locale={locale}
                        />
                        <VerticalFixturesColumn
                          player={playerB}
                          name={nameB}
                          side="b"
                          allFixtures={fixturesB}
                          expanded={expandedFixtures}
                          onToggleExpand={() =>
                            setExpandedFixtures((prev) => !prev)
                          }
                          showInlineToggle={false}
                          locale={locale}
                        />
                      </div>

                      {maxExtraCount > 0 ? (
                        <button
                          type="button"
                          aria-expanded={expandedFixtures}
                          onClick={() => setExpandedFixtures((prev) => !prev)}
                          className="mt-3 inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/40 px-4 py-2 text-xs font-bold text-sky-strong transition-colors hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          <span>
                            {expandedFixtures
                              ? copy.compare.fewerFixtures
                              : format(copy.compare.moreFixtures, {
                                  count: maxExtraCount,
                                })}
                          </span>
                          <ChevronDown
                            aria-hidden="true"
                            className={cn(
                              "size-4 shrink-0 transition-transform duration-200",
                              expandedFixtures && "rotate-180"
                            )}
                          />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <div className="bg-pitch-card space-y-2.5 px-3.5 py-3.5 text-white sm:px-5">
                  {editingSlot === "b" && playerA ? null : (
                    <CompareSlotCard
                      side="a"
                      slotTitle={copy.compare.slotATitle}
                      selectedPlayer={playerA}
                      excludedId={playerB?.id ?? null}
                      rows={rows}
                      locale={locale}
                      editing={editingSlot === "a"}
                      onEditingChange={(next) =>
                        setEditingSlot(next ? "a" : null)
                      }
                      compactMobileSelected
                      onSelect={(id) => {
                        onSelectSlotA(id);
                        setEditingSlot(null);
                      }}
                    />
                  )}

                  {editingSlot === "a" && playerB ? null : (
                    <CompareSlotCard
                      side="b"
                      slotTitle={copy.compare.slotBTitle}
                      selectedPlayer={playerB}
                      excludedId={playerA?.id ?? null}
                      rows={rows}
                      locale={locale}
                      editing={editingSlot === "b"}
                      onEditingChange={(next) =>
                        setEditingSlot(next ? "b" : null)
                      }
                      compactMobileSelected
                      onSelect={(id) => {
                        onSelectSlotB(id);
                        setEditingSlot(null);
                      }}
                    />
                  )}
                </div>

                {!ready ? (
                  <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                    <ArrowLeftRight
                      aria-hidden="true"
                      className="size-7 text-muted-foreground/45"
                    />
                    <p className="max-w-md text-xs font-medium leading-relaxed text-muted-foreground">
                      {copy.compare.emptyPrompt}
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </div>

          {/* ===============================================================
             DESKTOP EXPERIENCE (`lg+`):
             1. Top Row: `[Player A] — [Hexagon Radar] — [Player B]`
             2. Dedicated `SetPiecesComparisonBar` Directly Below Cards
             3. Bottom Row: `[Next 5 (+Expand) A] — [Statistics] — [Next 5 (+Expand) B]`
             =============================================================== */}
          <div className="hidden lg:block">
            <div className="bg-pitch-card px-6 py-5 text-white">
              {ready ? (
                <>
                  <div className="grid grid-cols-12 items-stretch gap-4">
                    <div className="col-span-4">
                      <CompareSlotCard
                        side="a"
                        slotTitle={copy.compare.slotATitle}
                        selectedPlayer={playerA}
                        excludedId={playerB.id}
                        rows={rows}
                        locale={locale}
                        editing={editingSlot === "a"}
                        onEditingChange={(next) =>
                          setEditingSlot(next ? "a" : null)
                        }
                        onSelect={(id) => {
                          onSelectSlotA(id);
                          setEditingSlot(null);
                        }}
                      />
                    </div>

                    <div className="col-span-4">
                      <HexagonRadarSvg
                        key={`${playerA.id}-${playerB.id}-desktop`}
                        axes={radarAxes}
                        nameA={nameA}
                        nameB={nameB}
                        embedded
                      />
                    </div>

                    <div className="col-span-4">
                      <CompareSlotCard
                        side="b"
                        slotTitle={copy.compare.slotBTitle}
                        selectedPlayer={playerB}
                        excludedId={playerA.id}
                        rows={rows}
                        locale={locale}
                        editing={editingSlot === "b"}
                        onEditingChange={(next) =>
                          setEditingSlot(next ? "b" : null)
                        }
                        onSelect={(id) => {
                          onSelectSlotB(id);
                          setEditingSlot(null);
                        }}
                      />
                    </div>
                  </div>

                  {/* Dedicated Set-Pieces Bar Directly Under the Cards */}
                  <SetPiecesComparisonBar
                    playerA={playerA}
                    playerB={playerB}
                    locale={locale}
                  />
                </>
              ) : (
                <div className="grid grid-cols-2 items-stretch gap-4">
                  <CompareSlotCard
                    side="a"
                    slotTitle={copy.compare.slotATitle}
                    selectedPlayer={playerA}
                    excludedId={playerB?.id ?? null}
                    rows={rows}
                    locale={locale}
                    editing={editingSlot === "a"}
                    onEditingChange={(next) =>
                      setEditingSlot(next ? "a" : null)
                    }
                    showNext3
                    onSelect={(id) => {
                      onSelectSlotA(id);
                      setEditingSlot(null);
                    }}
                  />

                  <CompareSlotCard
                    side="b"
                    slotTitle={copy.compare.slotBTitle}
                    selectedPlayer={playerB}
                    excludedId={playerA?.id ?? null}
                    rows={rows}
                    locale={locale}
                    editing={editingSlot === "b"}
                    onEditingChange={(next) =>
                      setEditingSlot(next ? "b" : null)
                    }
                    showNext3
                    onSelect={(id) => {
                      onSelectSlotB(id);
                      setEditingSlot(null);
                    }}
                  />
                </div>
              )}
            </div>

            {!ready ? (
              <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
                <ArrowLeftRight
                  aria-hidden="true"
                  className="size-8 text-muted-foreground/45"
                />
                <p className="max-w-md text-sm font-medium leading-relaxed text-muted-foreground">
                  {copy.compare.emptyPrompt}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-12 items-start gap-5 p-6">
                {/* Left/Start: Player A Vertical Fixtures + Collapse Menu */}
                <div className="col-span-3">
                  <h3 className="mb-2.5 text-center font-sans text-sm font-extrabold text-muted-foreground">
                    {copy.compare.fixturesTitle}
                  </h3>
                  <VerticalFixturesColumn
                    player={playerA}
                    name={nameA}
                    side="a"
                    allFixtures={fixturesA}
                    expanded={expandedFixtures}
                    onToggleExpand={() =>
                      setExpandedFixtures((prev) => !prev)
                    }
                    locale={locale}
                  />
                </div>

                {/* Center: Pure Numeric Statistics */}
                <div className="col-span-6">
                  <h3 className="mb-2.5 text-center font-sans text-base font-extrabold text-navy">
                    {copy.compare.statsTitle}
                  </h3>
                  <StatsBreakdownCard
                    playerA={playerA}
                    playerB={playerB}
                    priceA={priceA}
                    priceB={priceB}
                    bothKeepers={bothKeepers}
                    locale={locale}
                  />
                </div>

                {/* Right/End: Player B Vertical Fixtures + Collapse Menu */}
                <div className="col-span-3">
                  <h3 className="mb-2.5 text-center font-sans text-sm font-extrabold text-muted-foreground">
                    {copy.compare.fixturesTitle}
                  </h3>
                  <VerticalFixturesColumn
                    player={playerB}
                    name={nameB}
                    side="b"
                    allFixtures={fixturesB}
                    expanded={expandedFixtures}
                    onToggleExpand={() =>
                      setExpandedFixtures((prev) => !prev)
                    }
                    locale={locale}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
