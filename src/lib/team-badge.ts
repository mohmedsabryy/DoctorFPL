/**
 * Team crests, resolved against the Premier League static asset host.
 *
 * Same contract as player-image.ts: a pure URL builder that makes no network
 * call and never throws. The component walks the failure path (short-name
 * chip) in onError, which is the only place a CDN 404 is observable.
 *
 * Only the shield form exists — `badges/70/t{code}.png` is verified 200 while
 * `badges/70/r{code}.png` is 403 — and unlike player photos it is NOT
 * season-scoped, so no season constant belongs here.
 *
 * NOTE ON THE HOST: resources.premierleague.com is a static asset host, not
 * the FPL API; an <img> pointing at it is the entire point (same rule as
 * player-image.ts).
 */

const CDN_BASE = "https://resources.premierleague.com";

/** The verified size; the dialog header renders it at 36px, so 70 covers 2x. */
export const TEAM_BADGE_SIZE = 70;

export function getTeamBadge(code: number | null | undefined): string | null {
  if (typeof code !== "number" || !Number.isInteger(code) || code <= 0) {
    return null;
  }

  return `${CDN_BASE}/premierleague/badges/${TEAM_BADGE_SIZE}/t${code}.png`;
}
