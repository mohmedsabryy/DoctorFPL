"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { DREAM_TEAM_STAR_PATH_D } from "@/components/dream-team/dream-team-badge";
import {
  computeStandalonePitchViewBox,
  DoctorStadiumLedLabels,
  DoctorStadiumPitchSvg,
} from "@/components/pitch/doctor-stadium-pitch";
import {
  formatDreamTeamCardName,
  groupDreamTeamByLines,
} from "@/lib/dream-team-engine";
import type { DreamTeamPlayerItem } from "@/lib/dream-team-types";
import { getPlayerImage, playerImageChain } from "@/lib/player-image";
import { computeTeamRevealLayout } from "@/lib/studio-team-layout";
import type { TeamRevealFormation } from "@/lib/studio-team-types";
import { cn } from "@/lib/utils";

const PLACEHOLDER_PHOTO_SRC = "/images/player-placeholder.svg";

/**
 * Always displays the official Premier League player cutout portrait
 * (top-anchored chest-up framing matching Doctor Studio Team Reveal),
 * walking `[110, 40]` with graceful silhouette fallback — never club shirts.
 */
const DreamTeamPlayerPhoto = memo(function DreamTeamPlayerPhoto({
  player,
}: {
  player: DreamTeamPlayerItem;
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

/**
 * Interactive 3D Broadcast Stadium Pitch for the Official FPL Dream Team:
 * - Reuses Doctor Studio Team Reveal's exact 3D Stadium Pitch, Broadcast 3D Box
 *   Goal, Fixed Angled DoctorFPL LED Ad Boards, and deterministic layout math.
 * - Strictly 11 starters (ZERO bench) with player photos always shown.
 * - Highlights the official Player of the Week / Season with a mint star rim.
 */
export const DreamTeamPitch = memo(function DreamTeamPitch({
  formation,
  players,
  onSelectPlayer,
}: {
  formation: TeamRevealFormation;
  players: readonly DreamTeamPlayerItem[];
  onSelectPlayer: (player: DreamTeamPlayerItem) => void;
}) {
  const layout = useMemo(
    () =>
      computeTeamRevealLayout({
        format: "portrait",
        formation,
        showBench: false,
        hasHeader: false,
        hasSubline: true,
      }),
    [formation]
  );

  const viewBox = useMemo(
    () => computeStandalonePitchViewBox(layout.pitch),
    [layout.pitch]
  );

  const lines = useMemo(() => groupDreamTeamByLines(players), [players]);
  const slotPairs = useMemo(
    () => [
      ...lines.gkp.map((p, i) => ({ uid: `gkp_${i}`, player: p })),
      ...lines.def.map((p, i) => ({ uid: `def_${i}`, player: p })),
      ...lines.mid.map((p, i) => ({ uid: `mid_${i}`, player: p })),
      ...lines.fwd.map((p, i) => ({ uid: `fwd_${i}`, player: p })),
    ],
    [lines]
  );

  const isDenseFormation =
    lines.def.length >= 5 || lines.mid.length >= 5;

  return (
    <div className="dream-team-pitch-wrap mx-auto w-full">
      <div
        dir="ltr"
        style={{ aspectRatio: `${viewBox.width} / ${viewBox.height}` }}
        className="dream-team-stadium-stage relative mx-auto w-full overflow-hidden select-none"
      >
        {/* Shared Studio Team Reveal 3D Stadium Pitch + 3D Box Goal + Angled LED Boards */}
        <DoctorStadiumPitchSvg
          canvasWidth={layout.canvasWidth}
          canvasHeight={layout.canvasHeight}
          pitch={layout.pitch}
          viewBox={viewBox}
        />

        {/* Fixed DoctorFPL LED Ad Board Brand Overlays (100% flush inside top pitch corners) */}
        <DoctorStadiumLedLabels pitch={layout.pitch} viewBox={viewBox} />

        {/* All 11 Official Dream Team Starters positioned inside the angled touchlines */}
        {slotPairs.map(({ uid, player }) => {
          const rect = layout.cardsByUid[uid];
          if (!rect) return null;

          const displayName = formatDreamTeamCardName(player.webName);
          const leftPct = `${((rect.x - viewBox.x) / viewBox.width) * 100}%`;
          const topPct = `${((rect.y - viewBox.y) / viewBox.height) * 100}%`;
          const widthPct = `${(rect.width / viewBox.width) * 100}%`;
          const heightPct = `${(rect.height / viewBox.height) * 100}%`;

          return (
            <button
              key={player.id}
              type="button"
              data-star={player.isTopPlayer ? "true" : "false"}
              onClick={() => onSelectPlayer(player)}
              style={{
                left: leftPct,
                top: topPct,
                width: widthPct,
                height: heightPct,
              }}
              className="dream-team-pitch-card group absolute flex cursor-pointer flex-col overflow-hidden text-center focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none active:scale-95"
            >
              {/* Star of the Week / Season Corner Emblem (DoctorFPL Navy + Exact Reference Star) */}
              {player.isTopPlayer ? (
                <span
                  aria-hidden="true"
                  className="dream-team-card-star absolute z-20 flex items-center justify-center rounded-full bg-navy-deep shadow-sm ring-1 ring-dream-star-fill/70"
                >
                  <svg
                    viewBox="0 0 64 64"
                    fill="none"
                    className="dream-team-card-star-svg"
                  >
                    <path
                      d={DREAM_TEAM_STAR_PATH_D}
                      transform="translate(0.6 0.65)"
                      fill="var(--color-dream-star-edge)"
                    />
                    <path
                      d={DREAM_TEAM_STAR_PATH_D}
                      fill="var(--color-dream-star-fill)"
                    />
                  </svg>
                </span>
              ) : null}

              {/* Player Portrait Window (Always Cutout Photo, Top-Anchored Zoom) */}
              <div className="relative flex min-h-0 w-full flex-1 justify-center overflow-hidden">
                <DreamTeamPlayerPhoto player={player} />
              </div>

              {/* Crisp High-Contrast Nameplate */}
              <div
                data-dense={isDenseFormation ? "true" : "false"}
                className="dream-team-card-name-row flex w-full shrink-0 items-center justify-center bg-white px-0.5 sm:px-1"
              >
                <span
                  dir="ltr"
                  data-dense={isDenseFormation ? "true" : "false"}
                  className="dream-team-card-name w-full truncate font-extrabold leading-none text-navy-deep"
                >
                  {displayName}
                </span>
              </div>

              {/* Official Points Strip */}
              <div
                data-dense={isDenseFormation ? "true" : "false"}
                className={cn(
                  "dream-team-card-pts-row flex w-full shrink-0 items-center justify-center px-0.5 sm:px-1",
                  player.isTopPlayer
                    ? "dream-team-pts-bar-star text-navy-deep"
                    : "dream-team-pts-bar text-white"
                )}
              >
                <span
                  dir="ltr"
                  data-dense={isDenseFormation ? "true" : "false"}
                  className="dream-team-card-pts font-heading font-black leading-none tabular-nums"
                >
                  {player.points}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
});
