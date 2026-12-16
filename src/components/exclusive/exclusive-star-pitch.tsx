"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import {
  computeStandalonePitchViewBox,
  DoctorStadiumLedLabels,
  DoctorStadiumPitchSvg,
} from "@/components/pitch/doctor-stadium-pitch";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { formatDreamTeamCardName } from "@/lib/dream-team-engine";
import type {
  ExclusiveChipCode,
  ExclusivePitchPlayer,
} from "@/lib/exclusive-teams-types";
import { getPlayerImage, playerImageChain } from "@/lib/player-image";
import { computeTeamRevealLayout } from "@/lib/studio-team-layout";
import type { TeamRevealFormation } from "@/lib/studio-team-types";
import { cn } from "@/lib/utils";

const PLACEHOLDER_PHOTO_SRC = "/images/player-placeholder.svg";

const PitchPlayerPhoto = memo(function PitchPlayerPhoto({
  player,
}: {
  player: ExclusivePitchPlayer;
}) {
  const chain = playerImageChain(110);
  const [step, setStep] = useState(0);

  useEffect(() => {
    setStep(0);
  }, [player.id, player.code]);

  const activeSize = chain[step];
  const photoSrc = activeSize ? getPlayerImage(player.code, activeSize) : null;

  if (!photoSrc) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element -- Static fallback silhouette SVG. */
      <img
        src={PLACEHOLDER_PHOTO_SRC}
        alt=""
        draggable={false}
        decoding="async"
        className="pointer-events-none size-full object-contain p-1 select-none"
      />
    );
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element -- Official PL player studio cutout with CDN size fallback. */
    <img
      src={photoSrc}
      alt=""
      draggable={false}
      decoding="async"
      onError={() => setStep((prev) => prev + 1)}
      className="dream-team-photo-img pointer-events-none w-auto max-w-none self-start object-contain select-none"
    />
  );
});

const BENCH_POSITION_CODES = [
  "GKP", // i18n-exempt: standard FPL position code
  "1", // i18n-exempt: universal bench slot number
  "2", // i18n-exempt: universal bench slot number
  "3", // i18n-exempt: universal bench slot number
] as const;

/**
 * Interactive 15-Player 3D Broadcast Stadium Pitch (`11 Starters + 4 Bench Dugout`)
 * for Exclusive Teams:
 * - Reuses DoctorFPL's exact 3D Stadium Pitch, Broadcast 3D Box Goal, and flush
 *   angled `DOCTOR FPL` / `doctorfpl.com` LED Ad Boards.
 * - Renders official player portraits, `(C)/(V)/(TC)` badges, auto-sub markers,
 *   and live/final points on every card.
 */
export const ExclusiveStarPitch = memo(function ExclusiveStarPitch({
  locale,
  formation,
  activeChip,
  starters,
  bench,
  onSelectPlayer,
}: {
  locale: Locale;
  formation: TeamRevealFormation;
  activeChip: ExclusiveChipCode | null;
  starters: readonly ExclusivePitchPlayer[];
  bench: readonly ExclusivePitchPlayer[];
  onSelectPlayer: (player: ExclusivePitchPlayer) => void;
}) {
  const copy = getDictionary(locale).exclusiveTeams;

  const layout = useMemo(
    () =>
      computeTeamRevealLayout({
        format: "portrait",
        formation,
        showBench: true,
        hasHeader: false,
        hasSubline: true,
      }),
    [formation]
  );

  const viewBox = useMemo(
    () => computeStandalonePitchViewBox(layout.pitch),
    [layout.pitch]
  );

  const slotPairs = useMemo(() => {
    const gkp = starters.filter((p) => p.positionId === 1);
    const def = starters.filter((p) => p.positionId === 2);
    const mid = starters.filter((p) => p.positionId === 3);
    const fwd = starters.filter((p) => p.positionId === 4);

    return [
      ...gkp.map((p, i) => ({ uid: `gkp_${i}`, player: p, isBench: false, benchIdx: -1 })),
      ...def.map((p, i) => ({ uid: `def_${i}`, player: p, isBench: false, benchIdx: -1 })),
      ...mid.map((p, i) => ({ uid: `mid_${i}`, player: p, isBench: false, benchIdx: -1 })),
      ...fwd.map((p, i) => ({ uid: `fwd_${i}`, player: p, isBench: false, benchIdx: -1 })),
      ...bench.slice(0, 4).map((p, i) => ({
        uid: `bench_${i}`,
        player: p,
        isBench: true,
        benchIdx: i,
      })),
    ];
  }, [starters, bench]);

  const isDense =
    starters.filter((p) => p.positionId === 2).length >= 5 ||
    starters.filter((p) => p.positionId === 3).length >= 5;

  const benchTray = layout.pitch.benchTray;
  const isBenchBoost = activeChip === "BB";
  const isTripleCapChip = activeChip === "TC";

  return (
    <div className="dream-team-pitch-wrap mx-auto w-full">
      <div
        dir="ltr"
        style={{ aspectRatio: `${viewBox.width} / ${viewBox.height}` }}
        className="dream-team-stadium-stage relative mx-auto w-full overflow-hidden select-none"
      >
        {/* Shared DoctorFPL 3D Stadium Pitch + 3D Box Goal + Angled LED Boards */}
        <DoctorStadiumPitchSvg
          canvasWidth={layout.canvasWidth}
          canvasHeight={layout.canvasHeight}
          pitch={layout.pitch}
          viewBox={viewBox}
        />

        {/* Fixed DoctorFPL LED Ad Board Brand Overlays */}
        <DoctorStadiumLedLabels pitch={layout.pitch} viewBox={viewBox} />

        {/* Frosted Stadium Bench Dugout Tray */}
        {benchTray ? (
          <div
            style={{
              left: `${((benchTray.x - viewBox.x) / viewBox.width) * 100}%`,
              top: `${((benchTray.y - viewBox.y) / viewBox.height) * 100}%`,
              width: `${(benchTray.width / viewBox.width) * 100}%`,
              height: `${(benchTray.height / viewBox.height) * 100}%`,
            }}
            className="exclusive-bench-tray pointer-events-none absolute rounded-2xl"
          >
            <div className="absolute inset-x-0 -top-2.5 flex justify-center">
              <span
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-chip-gw font-black tracking-wide shadow-sm",
                  isBenchBoost
                    ? "border-pitch/70 bg-pitch text-navy-deep"
                    : "border-white/25 bg-navy-deep/92 text-white"
                )}
              >
                {isBenchBoost ? copy.benchBoostActive : copy.benchLabel}
              </span>
            </div>
          </div>
        ) : null}

        {/* All 15 Players (11 Starters + 4 Bench) */}
        {slotPairs.map(({ uid, player, isBench, benchIdx }) => {
          const rect = layout.cardsByUid[uid];
          if (!rect) return null;

          const displayName = formatDreamTeamCardName(player.webName);
          const leftPct = `${((rect.x - viewBox.x) / viewBox.width) * 100}%`;
          const topPct = `${((rect.y - viewBox.y) / viewBox.height) * 100}%`;
          const widthPct = `${(rect.width / viewBox.width) * 100}%`;
          const heightPct = `${(rect.height / viewBox.height) * 100}%`;
          const isTripleCaptain = player.isCaptain && isTripleCapChip;

          return (
            <button
              key={`${uid}-${player.id}`}
              type="button"
              data-star={player.isCaptain ? "true" : "false"}
              onClick={() => onSelectPlayer(player)}
              style={{
                left: leftPct,
                top: topPct,
                width: widthPct,
                height: heightPct,
              }}
              className={cn(
                "dream-team-pitch-card group absolute flex cursor-pointer flex-col overflow-hidden text-center focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none active:scale-95",
                isBench && !isBenchBoost && "opacity-92"
              )}
            >
              {/* Bench Order Micro Tag (`GKP / 1 / 2 / 3`) */}
              {isBench && benchIdx >= 0 ? (
                <span
                  aria-hidden="true"
                  className="exclusive-pitch-corner-tag absolute start-1 top-1 z-20 rounded-md bg-navy-deep/90 px-1 py-0.5 font-heading font-black text-white/90"
                >
                  {BENCH_POSITION_CODES[benchIdx] ?? String(benchIdx)}
                </span>
              ) : null}

              {/* Captain / Triple Captain / Vice Badge */}
              {player.isCaptain ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "exclusive-captain-pill absolute end-1 top-1 z-20 flex items-center justify-center rounded-full font-heading font-black shadow-sm ring-1",
                    isTripleCaptain
                      ? "bg-gold text-navy-deep ring-white/80"
                      : "bg-navy-deep text-pitch ring-pitch/70"
                  )}
                >
                  {isTripleCaptain
                    ? "TC" // i18n-exempt: universal FPL Triple Captain code
                    : "C" /* i18n-exempt: universal FPL Captain code */}
                </span>
              ) : player.isVice ? (
                <span
                  aria-hidden="true"
                  className="exclusive-captain-pill absolute end-1 top-1 z-20 flex items-center justify-center rounded-full bg-navy-deep/90 font-heading font-black text-white shadow-sm ring-1 ring-white/45"
                >
                  {"V" /* i18n-exempt: universal FPL Vice-Captain code */}
                </span>
              ) : null}

              {/* Auto-Sub Indicator (`in` / `out`) */}
              {player.autoSubState ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "exclusive-autosub-pill absolute start-1 top-1 z-20 flex items-center justify-center rounded-full shadow-sm",
                    player.autoSubState === "in"
                      ? "bg-pitch text-navy-deep"
                      : "bg-danger text-white"
                  )}
                >
                  {player.autoSubState === "in" ? (
                    <ArrowUpRight className="size-2.5" />
                  ) : (
                    <ArrowDownLeft className="size-2.5" />
                  )}
                </span>
              ) : null}

              {/* Top-Anchored Official Cutout Portrait Window (Flex-1 absorbs rounding so bottom bars never clip) */}
              <div className="relative flex min-h-0 w-full flex-1 items-start justify-center overflow-hidden">
                <PitchPlayerPhoto player={player} />
              </div>

              {/* Crisp White Nameplate */}
              <div
                data-dense={isDense || isBench ? "true" : "false"}
                className="exclusive-pitch-name-row flex w-full shrink-0 items-center justify-center bg-white px-0.5 sm:px-1"
              >
                <span
                  dir="ltr"
                  className={cn(
                    "dream-team-card-name block w-full truncate font-extrabold leading-none text-navy-deep",
                    (isDense || isBench) && "dream-team-card-name-dense"
                  )}
                >
                  {displayName}
                </span>
              </div>

              {/* Bottom Official GW Points Strip (Generous height & dead-center digits) */}
              <div
                data-dense={isDense || isBench ? "true" : "false"}
                className={cn(
                  "exclusive-pitch-pts-row flex w-full shrink-0 items-center justify-center px-0.5 font-heading font-black tabular-nums",
                  player.isCaptain
                    ? "dream-team-card-pts-star text-navy-deep"
                    : isBench && !isBenchBoost
                      ? "bg-navy-deep/90 text-white/90"
                      : "dream-team-card-pts-navy text-white"
                )}
              >
                <span
                  dir="ltr"
                  data-dense={isDense || isBench ? "true" : "false"}
                  className="exclusive-pitch-pts-text leading-none"
                >
                  {player.displayPoints}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
});
