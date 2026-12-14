/**
 * Official 2026/27 Premier League 3D club kit resolver.
 *
 * All 40 season kits (20 outfield + 20 goalkeeper) are bundled as lightweight
 * same-origin PNGs under `public/images/kits/` so Doctor Studio renders them at
 * 0ms latency and exports high-res `<canvas>` graphics with zero CORS issues
 * and zero Vercel Image Optimization quota cost.
 */

const KIT_CDN_BASE =
  "https://fantasy.premierleague.com/dist/img/shirts/standard";

/**
 * Same-origin URL for a club's official 3D Premier League kit.
 * Automatically picks the goalkeeper long-sleeve kit when `isGoalkeeper` is true.
 */
export function getTeamKit(
  teamCode: number | null | undefined,
  isGoalkeeper = false
): string | null {
  if (
    typeof teamCode !== "number" ||
    !Number.isInteger(teamCode) ||
    teamCode <= 0
  ) {
    return null;
  }

  const suffix = isGoalkeeper ? "_1" : "";
  return `/images/kits/shirt_${teamCode}${suffix}.png`;
}

/**
 * Upstream FPL CDN fallback URL if a future-season club code is not yet
 * mirrored locally under `public/images/kits/`.
 */
export function getTeamKitCdnFallback(
  teamCode: number | null | undefined,
  isGoalkeeper = false
): string | null {
  if (
    typeof teamCode !== "number" ||
    !Number.isInteger(teamCode) ||
    teamCode <= 0
  ) {
    return null;
  }

  const suffix = isGoalkeeper ? "_1" : "";
  return `${KIT_CDN_BASE}/shirt_${teamCode}${suffix}-220.png`;
}
