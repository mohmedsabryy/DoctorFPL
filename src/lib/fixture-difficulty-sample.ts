/**
 * PHASE 1 REPLACEMENT POINT — read this before changing anything here.
 *
 * The sign-in and sign-up pages show a small fixture-difficulty preview. The
 * values below are a FROZEN SNAPSHOT taken from the FPL API
 * (`bootstrap-static` + `fixtures`) on 2026-09-24: real opponents, real
 * home/away, real difficulty ratings for gameweeks 6-8. Nothing here is
 * invented — but nothing here is live either.
 *
 * Why not live yet:
 *   /signin sits on the pre-deadline spike path as a public, cacheable page.
 *   Making it call the unofficial FPL API on render would add an external
 *   failure mode to the one page that must never fail, and it is Phase 1's job
 *   to build the cached pipeline that does this properly.
 *
 * Why this cannot ship as-is:
 *   A fixture grid is only meaningful for the gameweeks it names. Once GW6 is
 *   in the past this block is WRONG, and a wrong number on a data product costs
 *   more trust than a missing one. Phase 1 must feed `FixtureDifficultyPreview`
 *   from the cached pipeline before launch — the component already takes its
 *   rows as props, so that is a data-source swap, not a redesign.
 */

export type FixtureDifficulty = 1 | 2 | 3 | 4 | 5;

export type FixtureCell = {
  opponent: string;
  home: boolean;
  difficulty: FixtureDifficulty;
};

export type FixtureRow = {
  team: string;
  fixtures: FixtureCell[];
};

export const PREVIEW_GAMEWEEKS = [6, 7, 8];

export const PREVIEW_ROWS: FixtureRow[] = [
  {
    team: "LIV",
    fixtures: [
      { opponent: "MCI", home: true, difficulty: 4 },
      { opponent: "BRE", home: false, difficulty: 3 },
      { opponent: "BHA", home: true, difficulty: 2 },
    ],
  },
  {
    team: "IPS",
    fixtures: [
      { opponent: "FUL", home: true, difficulty: 2 },
      { opponent: "MCI", home: false, difficulty: 5 },
      { opponent: "NFO", home: true, difficulty: 3 },
    ],
  },
  {
    team: "EVE",
    fixtures: [
      { opponent: "HUL", home: false, difficulty: 2 },
      { opponent: "CHE", home: true, difficulty: 4 },
      { opponent: "ARS", home: false, difficulty: 5 },
    ],
  },
];
