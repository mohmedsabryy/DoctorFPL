/**
 * Player images, resolved against the FPL CDN.
 *
 * This module builds URLs and nothing else. It is deliberately pure, makes no
 * network call and never throws, because it is imported by components that
 * render on every request and by the Satori share image. Every place that needs
 * a player photo goes through here, so swapping image providers later touches
 * one file.
 *
 * NOTE ON THE HOST: `resources.premierleague.com` is a static asset host, not
 * the FPL API. The rule that the FPL API is never called from the browser does
 * not apply to it — an <img> on the client is the entire point, and the reason
 * there is no blob mirroring, no photo sync job and no column in the schema.
 * The API host is fantasy.premierleague.com, which appears nowhere in this file.
 *
 * A pure resolver CANNOT implement the fallback chain from
 * docs/02c-player-card.md §6: it has no way to observe that the CDN 404s a
 * given size. So this file exposes the ORDERED CHAIN and the component walks it
 * in onError, which is the only place the failure is visible.
 */

/**
 * The season-specific path segment.
 *
 * FPL bumps this every season (`premierleague25` -> `premierleague26`), so it
 * is a single constant here rather than a string built at each call site. It
 * belongs on the season-rollover checklist alongside the FPL id resets.
 */
export const PLAYER_IMAGE_SEASON = "premierleague25";

const CDN_BASE = "https://resources.premierleague.com";

/**
 * Only the sizes that actually exist on the CDN. The given sizes are verified;
 * `250x250` looks plausible and is NOT valid, which is exactly why this is a
 * closed union rather than a number.
 */
export const PLAYER_IMAGE_SIZES = [40, 110, 500] as const;

export type PlayerImageSize = (typeof PLAYER_IMAGE_SIZES)[number];

/** Largest first, which is the order the component steps down in. */
const FALLBACK_ORDER: readonly PlayerImageSize[] = [500, 110, 40];

/** Official Premier League CDN directory per PlayerImageSize (`110` is 110x140 portrait). */
const SIZE_SEGMENT: Record<PlayerImageSize, string> = {
  40: "40x40",
  110: "110x140",
  500: "500x500",
};

/**
 * The verified sizes at or below `size`, largest first — the chain to walk.
 *
 * This is a size fallback, not a player fallback: it exists because the CDN may
 * hold one size for a player and not another. A player with no photo at all
 * exhausts the chain and lands on the rendered placeholder.
 */
export function playerImageChain(size: PlayerImageSize): PlayerImageSize[] {
  return FALLBACK_ORDER.filter((candidate) => candidate <= size);
}

/**
 * The URL for one player at one size, or null when there is nothing sensible to
 * request.
 *
 * Returning null rather than throwing is the contract: a card must always
 * render, so a missing or malformed code is the component's problem to solve
 * with a placeholder, not an exception to propagate.
 */
export function getPlayerImage(
  playerCode: number | null | undefined,
  size: PlayerImageSize
): string | null {
  if (
    typeof playerCode !== "number" ||
    !Number.isInteger(playerCode) ||
    playerCode <= 0
  ) {
    return null;
  }

  return `${CDN_BASE}/${PLAYER_IMAGE_SEASON}/photos/players/${SIZE_SEGMENT[size]}/${playerCode}.png`;
}
