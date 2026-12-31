"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ImageDown } from "lucide-react";
import { fdrColour, fdrInk, isDifficulty } from "@/components/fdr/palette";
import { ClubLineupPitch } from "@/components/lineups/club-lineup-pitch";
import { SaveLineupImageDialog } from "@/components/lineups/save-lineup-image-dialog";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { getRealFormationSpec } from "@/lib/lineups-formations";
import type {
  LineupPlayerData,
  PublicClubLineupItem,
} from "@/lib/lineups-types";
import { availabilityKind } from "@/lib/player-badges";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";

function resolveProbBarClass(pct: number, isStarter: boolean): string {
  if (!isStarter) {
    return pct >= 35 ? "lineup-prob-fill-low" : "lineup-prob-fill-bench";
  }
  if (pct >= 80) return "lineup-prob-fill-high";
  if (pct >= 65) return "lineup-prob-fill-med";
  return "lineup-prob-fill-low";
}

function resolveProbTextClass(pct: number, isStarter: boolean): string {
  if (!isStarter) {
    return pct >= 35 ? "text-amber-700" : "text-slate-500";
  }
  if (pct >= 80) return "text-pitch-strong";
  if (pct >= 65) return "text-action";
  return "text-amber-700";
}

function resolveFplPosPillClass(posShort: string): string {
  switch (posShort) {
    case "GKP":
      return "pos-pill-gkp";
    case "DEF":
      return "pos-pill-def";
    case "MID":
      return "pos-pill-mid";
    case "FWD":
      return "pos-pill-fwd";
    default:
      return "bg-slate-100 text-slate-600";
  }
}

function resolveInlineFlagBadge(player: LineupPlayerData): {
  tone: "doubt" | "out";
  text: string;
} | null {
  const kind = availabilityKind(player.status);
  if (kind === "injured" || kind === "suspended" || kind === "unavailable") {
    return { tone: "out", text: "!" };
  }
  if (
    kind === "doubtful" ||
    (player.chanceOfPlaying !== null &&
      player.chanceOfPlaying > 0 &&
      player.chanceOfPlaying < 100)
  ) {
    const label =
      player.chanceOfPlaying !== null && player.chanceOfPlaying < 100
        ? `${player.chanceOfPlaying}%`
        : "!";
    return { tone: "doubt", text: label };
  }
  return null;
}

type ProbTableRow = {
  id: number;
  player: LineupPlayerData;
  posShort: "GKP" | "DEF" | "MID" | "FWD";
  lastMatchMinutes: number;
  startProbability: number;
  isStarter: boolean;
};

function StartProbabilityTable({
  title,
  count,
  accentClass,
  rows,
  lastPlayedGwId,
  locale,
}: {
  title: string;
  count: number;
  accentClass: string;
  rows: ProbTableRow[];
  lastPlayedGwId: number | null;
  locale: Locale;
}) {
  const copy = getDictionary(locale).lineups;
  const minsHeader = lastPlayedGwId
    ? format(copy.colLastGwMins, { gw: lastPlayedGwId })
    : copy.colMinsFallback;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/85 px-3 py-2 sm:px-4">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={cn("h-4 w-1 rounded-full", accentClass)}
          />
          <h3 className="font-heading text-xs font-extrabold text-navy sm:text-sm">
            {title}
          </h3>
        </div>
        <span
          dir="ltr"
          className="rounded-full bg-navy/8 px-2 py-0.5 font-heading text-micro font-extrabold text-navy tabular-nums"
        >
          {count}
        </span>
      </div>

      {/* Column Labels */}
      <div className="flex items-center gap-1.5 border-b border-slate-100 px-2.5 py-1.5 text-chip-gw font-bold text-slate-400 sm:gap-3 sm:px-4 sm:text-micro">
        <span className="min-w-0 flex-1 text-start">{copy.colPlayer}</span>
        <span className="w-9 shrink-0 text-center sm:w-11">{copy.colPos}</span>
        <span className="w-14 shrink-0 text-center leading-tight sm:w-26 sm:whitespace-nowrap">
          {minsHeader}
        </span>
        <span className="w-20 shrink-0 text-end sm:w-36">
          {copy.colStartPct}
        </span>
      </div>

      {/* Player Rows (Zero clipping on mobile; full portraits on sm+) */}
      <div className="divide-y divide-slate-100">
        {rows.map((row) => {
          const flag = resolveInlineFlagBadge(row.player);
          const clampedPct = Math.min(100, Math.max(0, row.startProbability));
          return (
            <Link
              key={row.id}
              href={localePath(locale, `/players?player=${row.player.id}`)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 transition-colors hover:bg-slate-50/90 sm:gap-3 sm:px-4 sm:py-1.5"
            >
              {/* Player Portrait (sm+) + Full Unclipped Name */}
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="hidden size-7 shrink-0 items-end justify-center overflow-hidden rounded-lg border border-slate-200/80 bg-slate-50 sm:flex">
                  <PlayerImage
                    code={row.player.code}
                    alt={row.player.webName}
                    size={40}
                    className="size-full object-contain object-top"
                  />
                </div>
                <div className="flex min-w-0 items-center gap-1">
                  <span
                    dir="ltr"
                    className="truncate font-heading text-xs font-extrabold text-navy sm:text-sm"
                  >
                    {row.player.webName}
                  </span>
                  {flag ? (
                    <span
                      dir="ltr"
                      className={cn(
                        "shrink-0 rounded px-1 py-0.5 font-heading text-chip-gw leading-none font-black tabular-nums",
                        flag.tone === "doubt"
                          ? "bg-gold-soft text-gold-strong"
                          : "bg-danger/10 text-fdr-5"
                      )}
                    >
                      {flag.text}
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Official FPL Position Pill (GKP / DEF / MID / FWD) */}
              <span
                dir="ltr"
                className={cn(
                  "w-9 shrink-0 rounded-md py-0.5 text-center font-sans text-chip-gw font-extrabold sm:w-11 sm:text-micro",
                  resolveFplPosPillClass(row.posShort)
                )}
              >
                {row.posShort}
              </span>

              {/* Last GW Minutes */}
              <span
                dir="ltr"
                className={cn(
                  "w-14 shrink-0 text-center font-sans text-xs font-bold tabular-nums sm:w-26",
                  row.lastMatchMinutes > 0 ? "text-navy" : "text-slate-400"
                )}
              >
                {row.lastMatchMinutes}
              </span>

              {/* Start % Progress Bar + Label */}
              <div className="flex w-20 shrink-0 items-center gap-1.5 sm:w-36 sm:gap-2.5">
                <div className="lineup-prob-track h-1.5 flex-1 sm:h-2">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      resolveProbBarClass(clampedPct, row.isStarter)
                    )}
                    style={{ width: `${clampedPct}%` }}
                  />
                </div>
                <span
                  dir="ltr"
                  className={cn(
                    "w-7.5 shrink-0 text-end font-heading text-micro font-black tabular-nums sm:w-9 sm:text-xs",
                    resolveProbTextClass(clampedPct, row.isStarter)
                  )}
                >
                  {`${clampedPct}%`}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Desktop Full-Width Horizontal Potential Starters Bench Strip (`lg+`):
 * Eliminates dead vertical whitespace beneath the Pitch while displaying the
 * club's top 5 rotation contenders like a broadcast matchday bench tray.
 */
function DesktopPotentialStartersStrip({
  rows,
  lastPlayedGwId,
  locale,
}: {
  rows: ProbTableRow[];
  lastPlayedGwId: number | null;
  locale: Locale;
}) {
  const copy = getDictionary(locale).lineups;
  const minsLabel = lastPlayedGwId
    ? format(copy.colLastGwMins, { gw: lastPlayedGwId })
    : copy.colMinsFallback;

  return (
    <div className="hidden overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/70 lg:block">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/75 bg-white px-4 py-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-4 w-1 rounded-full bg-gold"
          />
          <h3 className="font-heading text-sm font-extrabold text-navy">
            {copy.potentialStartersHeading}
          </h3>
        </div>
        <span className="text-micro font-semibold text-slate-400">
          {minsLabel}
        </span>
      </div>

      <div className="grid grid-cols-5 gap-2.5 p-3">
        {rows.map((row) => {
          const clampedPct = Math.min(100, Math.max(0, row.startProbability));
          const flag = resolveInlineFlagBadge(row.player);
          return (
            <Link
              key={row.id}
              href={localePath(locale, `/players?player=${row.player.id}`)}
              className="flex flex-col gap-2 rounded-xl border border-slate-200/85 bg-white p-2.5 transition-all hover:border-navy/25 hover:shadow-xs"
            >
              <div className="flex items-center gap-2">
                <div className="flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-lg border border-slate-200/80 bg-slate-50">
                  <PlayerImage
                    code={row.player.code}
                    alt={row.player.webName}
                    size={40}
                    className="size-full object-contain object-top"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span
                      dir="ltr"
                      className="truncate font-heading text-xs font-extrabold text-navy"
                    >
                      {row.player.webName}
                    </span>
                    {flag ? (
                      <span
                        dir="ltr"
                        className={cn(
                          "shrink-0 rounded px-1 py-0.5 font-heading text-chip-gw leading-none font-black",
                          flag.tone === "doubt"
                            ? "bg-gold-soft text-gold-strong"
                            : "bg-danger/10 text-fdr-5"
                        )}
                      >
                        {flag.text}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <span
                      dir="ltr"
                      className={cn(
                        "rounded px-1.5 py-0.5 font-sans text-chip-gw leading-none font-extrabold",
                        resolveFplPosPillClass(row.posShort)
                      )}
                    >
                      {row.posShort}
                    </span>
                    <span
                      dir="ltr"
                      className="font-sans text-chip-gw font-bold text-slate-500 tabular-nums"
                    >
                      {`${row.lastMatchMinutes}'`}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="lineup-prob-track h-1.5 flex-1">
                  <div
                    className={cn(
                      "h-full rounded-full",
                      resolveProbBarClass(clampedPct, false)
                    )}
                    style={{ width: `${clampedPct}%` }}
                  />
                </div>
                <span
                  dir="ltr"
                  className={cn(
                    "font-heading text-micro font-black tabular-nums",
                    resolveProbTextClass(clampedPct, false)
                  )}
                >
                  {`${clampedPct}%`}
                </span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Standalone Club Predicted Lineup Card (`/lineups`):
 * - Broadcast Club + Manager Header Banner with balanced desktop centerpiece
 *   (Formation + Opponent Crest & FDR + Kickoff time) eliminating middle void.
 * - Desktop (`lg+`): Matched-height Pitch + Starting XI (11) side-by-side, plus
 *   a full-width 5-card Potential Starters bench strip directly underneath.
 * - Mobile (`< lg`): Compact Pitch (with Start % right on every starter) +
 *   smooth 1-tap collapsible Minutes & Potential Starters details (auto-open
 *   when filtering a specific club, collapsed when scrolling all 20 clubs).
 */
export function ClubLineupCard({
  item,
  locale,
  gameweekId = 0,
  isAdmin = false,
  defaultExpandedMobile = false,
}: {
  item: PublicClubLineupItem;
  locale: Locale;
  gameweekId?: number;
  isAdmin?: boolean;
  defaultExpandedMobile?: boolean;
}) {
  const dict = getDictionary(locale);
  const copy = dict.lineups;
  const pressCopy = dict.pressConferences;
  const [managerImgFailed, setManagerImgFailed] = useState(false);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);

  const [mobileTableOpen, setMobileTableOpen] = useState(defaultExpandedMobile);
  const [syncedDefaultOpen, setSyncedDefaultOpen] = useState(
    defaultExpandedMobile
  );
  if (syncedDefaultOpen !== defaultExpandedMobile) {
    setSyncedDefaultOpen(defaultExpandedMobile);
    setMobileTableOpen(defaultExpandedMobile);
  }

  const clubName = clubDisplayName(
    {
      name: item.team.nameEn,
      shortName: item.team.shortName,
      nameAr: item.team.nameAr,
    },
    locale,
    dict
  );
  const visual = getClubManagerVisual(item.team.shortName);
  const showManagerCutout = Boolean(visual.imageSrc && !managerImgFailed);

  const spec = useMemo(
    () => getRealFormationSpec(item.lineup.formation),
    [item.lineup.formation]
  );

  const { slotsMap, startProbMap, startingRows } = useMemo(() => {
    const sMap = new Map<number, LineupPlayerData>();
    const pMap = new Map<number, number>();
    const assignmentBySlot = new Map(
      item.lineup.players.map((a) => [a.slot, a])
    );

    const rows: ProbTableRow[] = [];
    for (const slotSpec of spec.slots) {
      const assignment = assignmentBySlot.get(slotSpec.slot);
      if (!assignment) continue;
      const pct = assignment.startProbability ?? 80;
      sMap.set(slotSpec.slot, assignment.player);
      pMap.set(slotSpec.slot, pct);
      rows.push({
        id: assignment.player.id,
        player: assignment.player,
        posShort: assignment.player.positionShort,
        lastMatchMinutes: assignment.lastMatchMinutes ?? 0,
        startProbability: pct,
        isStarter: true,
      });
    }

    return { slotsMap: sMap, startProbMap: pMap, startingRows: rows };
  }, [item.lineup.players, spec.slots]);

  const potentialRows = useMemo<ProbTableRow[]>(
    () =>
      item.potentialStarters.map((candidate) => ({
        id: candidate.player.id,
        player: candidate.player,
        posShort: candidate.player.positionShort,
        lastMatchMinutes: candidate.lastMatchMinutes,
        startProbability: candidate.startProbability,
        isStarter: false,
      })),
    [item.potentialStarters]
  );

  const primaryFixture = item.fixtures[0] ?? null;
  const doctorNoteText =
    (locale === "ar" ? item.lineup.notesAr : item.lineup.notesEn)?.trim() ||
    null;
  const primaryOppLabel = primaryFixture
    ? clubDisplayName(
        {
          name: primaryFixture.opponentNameEn,
          shortName: primaryFixture.opponentShort,
          nameAr: primaryFixture.opponentNameAr,
        },
        locale,
        dict
      )
    : null;

  return (
    <article
      id={`club-${item.team.shortName.toLowerCase()}`}
      className="lineup-card-cv lineup-match-card overflow-hidden rounded-2xl"
    >
      {/* Signature Club + Manager Broadcast Header */}
      <header
        className={cn(
          "press-card-banner flex items-center text-white",
          visual.gradientClass
        )}
      >
        <div aria-hidden="true" className="press-card-banner-scrim" />

        {!showManagerCutout ? (
          <div aria-hidden="true" className="press-card-crest-watermark">
            <TeamBadge
              code={item.team.code}
              shortName={item.team.shortName}
              className="size-full object-contain"
            />
          </div>
        ) : null}

        {showManagerCutout && visual.imageSrc ? (
          /* eslint-disable-next-line @next/next/no-img-element -- local 2026/27 manager WebP cutout with graceful fallback */
          <img
            src={visual.imageSrc}
            alt={format(pressCopy.managerAlt, { club: clubName })}
            width={220}
            height={220}
            decoding="async"
            onError={() => setManagerImgFailed(true)}
            className="press-card-manager z-10"
          />
        ) : null}

        <div className="relative z-20 flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 pe-24 sm:px-5 sm:py-3.5 sm:pe-28">
          {/* Start: Crest + Club Name + Mobile Fixture/Date */}
          <div className="flex min-w-0 items-center gap-3 sm:gap-3.5">
            <div className="press-card-crest-halo flex size-11 shrink-0 items-center justify-center rounded-full p-1.5 shadow-xs sm:size-12">
              <TeamBadge
                code={item.team.code}
                shortName={item.team.shortName}
                className="size-8 object-contain sm:size-9"
              />
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-heading text-base font-extrabold text-white sm:text-xl">
                  {clubName}
                </h2>
                <span
                  dir="ltr"
                  aria-label={format(copy.formationAria, {
                    formation: item.lineup.formation,
                  })}
                  className="inline-flex items-center rounded-lg border border-pitch/35 bg-navy-deep/80 px-2 py-0.5 font-heading text-xs font-black text-pitch tabular-nums md:hidden"
                >
                  {item.lineup.formation}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/85">
                {/* Mobile inline fixture chips (desktop moves them to center broadcast capsule) */}
                <span className="inline-flex flex-wrap items-center gap-1 md:hidden">
                  {item.fixtures.length > 0 ? (
                    <>
                      <span className="font-semibold text-white/75">
                        {pressCopy.vsPrefix}
                      </span>
                      {item.fixtures.map((fx) => {
                        const colour = isDifficulty(fx.difficulty)
                          ? fdrColour(fx.difficulty)
                          : null;
                        const ink = isDifficulty(fx.difficulty)
                          ? fdrInk(fx.difficulty)
                          : "--color-navy";
                        return (
                          <span
                            key={fx.fixtureId}
                            dir="ltr"
                            className="inline-flex items-center rounded-md px-1.5 py-0.5 font-sans text-chip-gw font-extrabold shadow-2xs"
                            style={
                              colour
                                ? {
                                    backgroundColor: `var(${colour})`,
                                    color: `var(${ink})`,
                                  }
                                : undefined
                            }
                          >
                            {fx.opponentShort} (
                            {fx.isHome ? copy.homeShort : copy.awayShort})
                          </span>
                        );
                      })}
                    </>
                  ) : (
                    <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 text-chip-gw font-bold text-white/80">
                      {pressCopy.blankGwBadge}
                    </span>
                  )}
                  <span aria-hidden="true" className="text-white/45">
                    ·
                  </span>
                </span>

                <span className="text-micro font-medium text-white/80 sm:text-xs">
                  {copy.updatedAtLabel}{" "}
                  <LocalTime
                    iso={item.lineup.updatedAt}
                    locale={locale}
                    variant="editorialDate"
                  />
                </span>
              </div>
            </div>
          </div>

          {/* Desktop Centerpiece Capsule (eliminates empty middle void with real GW match context) */}
          <div className="hidden items-center gap-3 rounded-2xl border border-white/15 bg-navy-deep/45 px-4 py-2 backdrop-blur-xs md:flex">
            <span
              dir="ltr"
              aria-label={format(copy.formationAria, {
                formation: item.lineup.formation,
              })}
              className="inline-flex items-center rounded-lg border border-pitch/40 bg-navy-deep/90 px-2.5 py-1 font-heading text-xs font-black text-pitch tabular-nums"
            >
              {item.lineup.formation}
            </span>

            {primaryFixture && primaryOppLabel ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-5 w-px bg-white/20"
                />
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-white/75">
                    {pressCopy.vsPrefix}
                  </span>
                  <TeamBadge
                    code={primaryFixture.opponentCode}
                    shortName={primaryFixture.opponentShort}
                    className="size-6 shrink-0 object-contain"
                  />
                  <span className="font-heading text-sm font-extrabold text-white">
                    {primaryOppLabel}
                  </span>
                  {item.fixtures.map((fx) => {
                    const colour = isDifficulty(fx.difficulty)
                      ? fdrColour(fx.difficulty)
                      : null;
                    const ink = isDifficulty(fx.difficulty)
                      ? fdrInk(fx.difficulty)
                      : "--color-navy";
                    return (
                      <span
                        key={fx.fixtureId}
                        dir="ltr"
                        className="inline-flex items-center rounded-md px-1.5 py-0.5 font-sans text-chip-gw font-extrabold shadow-2xs"
                        style={
                          colour
                            ? {
                                backgroundColor: `var(${colour})`,
                                color: `var(${ink})`,
                              }
                            : undefined
                        }
                      >
                        {fx.opponentShort} (
                        {fx.isHome ? copy.homeShort : copy.awayShort})
                      </span>
                    );
                  })}
                  {primaryFixture.kickoffTime ? (
                    <LocalTime
                      iso={primaryFixture.kickoffTime}
                      locale={locale}
                      variant="fixtureKickoff"
                      className="hidden text-micro font-semibold text-white/75 xl:inline"
                    />
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <span
                  aria-hidden="true"
                  className="h-5 w-px bg-white/20"
                />
                <span className="text-xs font-bold text-white/80">
                  {pressCopy.blankGwBadge}
                </span>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Body */}
      <div className="space-y-3.5 p-3 sm:p-4 lg:space-y-4 lg:p-5">
        {/* Optional Bilingual Doctor Notes Banner (Shown above pitch when present) */}
        {doctorNoteText ? (
          <div className="lineup-doctor-notes-banner rounded-xl px-3.5 py-3 sm:px-4">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-navy px-2.5 py-0.5 font-heading text-micro font-extrabold text-white">
                <span
                  aria-hidden="true"
                  className="lineup-siren-icon text-xs"
                >
                  🚨
                </span>
                <span>{copy.doctorNotesTitle}</span>
              </span>
            </div>
            <p className="whitespace-pre-line text-xs leading-relaxed font-semibold text-navy sm:text-sm">
              {doctorNoteText}
            </p>
          </div>
        ) : null}

        {/* Top Split: Pitch + Starting XI (Side-by-side matched height on Desktop; Stacked w/ collapsible details on Mobile) */}
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 lg:items-stretch lg:gap-5">
          {/* Tactical Pitch */}
          <div className="lg:col-span-5">
            <ClubLineupPitch
              team={item.team}
              formation={item.lineup.formation}
              slotsMap={slotsMap}
              startProbMap={startProbMap}
              locale={locale}
              hideHeader
              matchDesktopTableHeight
              topCornerSlot={
                isAdmin ? (
                  <button
                    type="button"
                    aria-label={format(copy.saveImageAria, { club: clubName })}
                    onClick={() => setSaveDialogOpen(true)}
                    className="btn-tactile-pitch inline-flex h-8 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-micro font-black whitespace-nowrap text-navy-deep shadow-md"
                  >
                    <ImageDown
                      aria-hidden="true"
                      className="size-3.5 shrink-0"
                    />
                    <span>{copy.saveImageButton}</span>
                  </button>
                ) : undefined
              }
            />
          </div>

          {/* Desktop Always-Open Starting XI Table */}
          <div className="hidden lg:col-span-7 lg:block">
            <StartProbabilityTable
              title={copy.startingXiHeading}
              count={startingRows.length}
              accentClass="bg-pitch-strong"
              rows={startingRows}
              lastPlayedGwId={item.lastPlayedGwId}
              locale={locale}
            />
          </div>

          {/* Mobile 1-Tap Collapsible Details (keeps 20-club scrolling fast & clean) */}
          <div className="lg:hidden">
            <button
              type="button"
              aria-expanded={mobileTableOpen}
              onClick={() => setMobileTableOpen((prev) => !prev)}
              className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-extrabold text-navy transition-colors hover:border-navy/25 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-navy/30 focus-visible:outline-none"
            >
              <span>
                {mobileTableOpen
                  ? copy.mobileHideDetails
                  : copy.mobileShowDetails}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "size-4 shrink-0 text-navy transition-transform duration-200",
                  mobileTableOpen && "rotate-180"
                )}
              />
            </button>

            <div
              data-state={mobileTableOpen ? "open" : "closed"}
              className="fixture-accordion"
            >
              <div className="fixture-accordion-inner">
                <div className="space-y-3 pt-3">
                  <StartProbabilityTable
                    title={copy.startingXiHeading}
                    count={startingRows.length}
                    accentClass="bg-pitch-strong"
                    rows={startingRows}
                    lastPlayedGwId={item.lastPlayedGwId}
                    locale={locale}
                  />

                  {potentialRows.length > 0 ? (
                    <StartProbabilityTable
                      title={copy.potentialStartersHeading}
                      count={potentialRows.length}
                      accentClass="bg-gold"
                      rows={potentialRows}
                      lastPlayedGwId={item.lastPlayedGwId}
                      locale={locale}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Full-Width 5-Card Potential Starters Bench Strip */}
        {potentialRows.length > 0 ? (
          <DesktopPotentialStartersStrip
            rows={potentialRows}
            lastPlayedGwId={item.lastPlayedGwId}
            locale={locale}
          />
        ) : null}
      </div>

      {/* Admin-Only 2x Retina Predicted Lineup PNG Export Dialog */}
      {isAdmin && saveDialogOpen ? (
        <SaveLineupImageDialog
          open={saveDialogOpen}
          onOpenChange={setSaveDialogOpen}
          item={item}
          gameweekId={gameweekId}
          locale={locale}
        />
      ) : null}
    </article>
  );
}
