import {
  FPL_MAX_PER_CLUB,
  FPL_SQUAD_QUOTA,
  isValidFullSquad,
  isValidStartingXi,
  type FplPositionId,
} from "./fpl-rules";
import type { PlayerBoardItem } from "./player-types";

export type PitchSquadPlayer = {
  id: number;
  code: number;
  webName: string;
  webNameAr: string | null;
  teamId: number;
  teamCode: number;
  teamShort: string;
  teamShortAr: string | null;
  positionId: FplPositionId;
  gwPoints: number;
  form: number;
  selectedByPercent: number;
  costChangeEvent: number;
  isFlaggedOut: boolean;
  nextOpponentShort: string;
  nextOpponentShortAr: string;
  nextIsHome: boolean;
  nextDifficulty: number;
};

export type PitchSquadState = {
  starters: PitchSquadPlayer[];
  bench: PitchSquadPlayer[];
  captainId: number;
  viceCaptainId: number;
  /** Starter ID demonstrated as ruled out in Scenario 1 (Team News). */
  demoOutId: number;
  /** Bench ID that automatically replaces demoOutId in Scenario 1. */
  demoInId: number;
  /** Starter ID spotlighted in Scenario 2 (Captaincy metrics). */
  captainPickId: number;
  /** Low-owned in-form starter spotlighted in Scenario 3 (Differentials). */
  differentialPickId: number;
};

/** Clean Arabic transliterations for 2026/27 Premier League players when DB `webNameAr` is null. */
const ARABIC_WEB_NAMES: Record<string, string> = {
  Raya: "رايا",
  Tzolakis: "تزولاكيس",
  Verbruggen: "فيربروغن",
  Trafford: "ترافورد",
  "A.Becker": "أليسون",
  Kinsky: "كينسكي",
  Roefs: "رويفس",
  "De Cuyper": "دي كويبر", // i18n-exempt: player surname lookup key
  Vuskovic: "فوسكوفيتش",
  Gabriel: "غابرييل",
  "Van Hecke": "فان هيكي", // i18n-exempt: player surname lookup key
  Bogle: "بوجل",
  Konsa: "كونسا",
  Calafiori: "كالافيوري",
  Muharemović: "موهاريموفيتش",
  Tarkowski: "تاركوفسكي",
  Hill: "هيل",
  Araujo: "أراوخو",
  Silva: "سيلفا",
  Truffert: "تروفيرت",
  Hall: "هول",
  Groß: "غروس",
  Tavernier: "تافيرنييه",
  Wirtz: "فيرتز",
  Rogers: "روجرز",
  Cherki: "شركي",
  Belloumi: "بلومي",
  Ødegaard: "أوديغارد",
  Gomez: "غوميز",
  Rice: "رايس",
  Barnes: "بارنز",
  "Dewsbury-Hall": "ديوسبري هول",
  Palmer: "بالمر",
  Saka: "ساكا",
  Gakpo: "جاكبو",
  Semenyo: "سيمينيو",
  Xhaka: "تشاكا",
  "E.Le Fée": "لو في", // i18n-exempt: player surname lookup key
  Rudoni: "رودوني",
  Alysson: "أليسون",
  Haaland: "هالاند",
  Evanilson: "إيفانيلسون",
  Isak: "إيزاك",
  "N.Jackson": "جاكسون",
  Barry: "باري",
  McBurnie: "ماكبيرني",
  "Calvert-Lewin": "كالفيرت ليوين",
  "João Pedro": "جواو بيدرو", // i18n-exempt: player surname lookup key
  Kostoulas: "كوستولاس",
};

/** Clean Arabic club names for short display when DB `shortNameAr` is null. */
const ARABIC_TEAM_SHORTS: Record<string, string> = {
  ARS: "أرسنال",
  AVL: "أستون فيلا",
  BHA: "برايتون",
  BOU: "بورنموث",
  BRE: "برينتفورد",
  BUR: "بيرنلي",
  CHE: "تشيلسي",
  COV: "كوفنتري",
  CRY: "كريستال بالاس",
  EVE: "إيفرتون",
  FUL: "فولهام",
  HUL: "هال سيتي",
  LEE: "ليدز",
  LIV: "ليفربول",
  MCI: "مان سيتي",
  MUN: "مان يونايتد",
  NEW: "نيوكاسل",
  NFO: "نوتنغهام",
  SUN: "سندرلاند",
  TOT: "توتنهام",
  WHU: "وست هام",
  WOL: "وولفرهامبتون",
};

function resolveArabicPlayerName(
  webName: string,
  webNameAr: string | null
): string {
  if (webNameAr && webNameAr.trim().length > 0) return webNameAr;
  return ARABIC_WEB_NAMES[webName] ?? webName;
}

function resolveArabicTeamShort(
  shortName: string,
  shortNameAr: string | null
): string {
  if (shortNameAr && shortNameAr.trim().length > 0) return shortNameAr;
  return ARABIC_TEAM_SHORTS[shortName] ?? shortName;
}

function toPositionId(id: number): FplPositionId {
  if (id === 1 || id === 2 || id === 3 || id === 4) return id;
  return 3;
}

function deriveDeterministicGwPoints(
  row: PlayerBoardItem,
  boostIndex: number
): number {
  const latestSpark = [...row.formSpark]
    .reverse()
    .find((val): val is number => typeof val === "number" && val > 0);
  if (latestSpark !== undefined) {
    return Math.min(24, Math.max(2, Math.round(latestSpark)));
  }
  const fromForm = Math.round((row.form ?? 5) + 2);
  return Math.min(15, Math.max(5, fromForm + (boostIndex % 3)));
}

function mapBoardPlayer(
  row: PlayerBoardItem,
  index: number,
  flaggedOut = false
): PitchSquadPlayer {
  const nextFix = row.nextFixtures[0];
  const oppShort = nextFix?.opponent.shortName ?? "WOL"; // i18n-exempt: club short code
  return {
    id: row.id,
    code: row.code,
    webName: row.webName,
    webNameAr: resolveArabicPlayerName(row.webName, row.webNameAr),
    teamId: row.team.id,
    teamCode: row.team.code,
    teamShort: row.team.shortName,
    teamShortAr: resolveArabicTeamShort(row.team.shortName, row.team.shortNameAr),
    positionId: toPositionId(row.position.id),
    gwPoints: flaggedOut ? 0 : deriveDeterministicGwPoints(row, index),
    form: Number((row.form ?? 5).toFixed(1)),
    selectedByPercent: Number((row.selectedByPercent ?? 12).toFixed(1)),
    costChangeEvent: row.costChangeEvent,
    isFlaggedOut: flaggedOut,
    nextOpponentShort: oppShort,
    nextOpponentShortAr: resolveArabicTeamShort(oppShort, null),
    nextIsHome: nextFix?.isHome ?? index % 2 === 0,
    nextDifficulty: nextFix?.difficulty ?? 2,
  };
}

/**
 * Curated fallback 15-man 2026/27 Premier League squad adhering strictly to:
 * - 2 GKP, 5 DEF, 5 MID, 3 FWD
 * - Max 3 players per club (ARS:3, BOU:3, BHA:2, LIV:2, LEE:2, CHE:1, MCI:1, TOT:1)
 * - Valid 3-4-3 starting XI + [GKP, SUB1, SUB2, SUB3] bench
 */
export const FALLBACK_PITCH_SQUAD: PitchSquadState = {
  starters: [
    // GKP (1)
    {
      id: 109,
      code: 489639,
      webName: "Verbruggen", // i18n-exempt: player surname
      webNameAr: "فيربروغن",
      teamId: 5,
      teamCode: 36,
      teamShort: "BHA", // i18n-exempt: club code
      teamShortAr: "برايتون",
      positionId: 1,
      gwPoints: 7,
      form: 5.2,
      selectedByPercent: 24.6,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "LEE", // i18n-exempt: club code
      nextOpponentShortAr: "ليدز",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    // DEF (3)
    {
      id: 4,
      code: 226597,
      webName: "Gabriel", // i18n-exempt: player surname
      webNameAr: "غابرييل",
      teamId: 1,
      teamCode: 3,
      teamShort: "ARS", // i18n-exempt: club code
      teamShortAr: "أرسنال",
      positionId: 2,
      gwPoints: 8,
      form: 5.0,
      selectedByPercent: 26.7,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "SUN", // i18n-exempt: club code
      nextOpponentShortAr: "سندرلاند",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    {
      id: 115,
      code: 465730,
      webName: "De Cuyper", // i18n-exempt: player surname
      webNameAr: "دي كويبر",
      teamId: 5,
      teamCode: 36,
      teamShort: "BHA", // i18n-exempt: club code
      teamShortAr: "برايتون",
      positionId: 2,
      gwPoints: 9,
      form: 4.2,
      selectedByPercent: 50.0,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "LEE", // i18n-exempt: club code
      nextOpponentShortAr: "ليدز",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    {
      id: 60,
      code: 463981,
      webName: "Hill", // i18n-exempt: player surname
      webNameAr: "هيل",
      teamId: 3,
      teamCode: 91,
      teamShort: "BOU", // i18n-exempt: club code
      teamShortAr: "بورنموث",
      positionId: 2,
      gwPoints: 10,
      form: 8.8,
      selectedByPercent: 4.0,
      costChangeEvent: 1,
      isFlaggedOut: false,
      nextOpponentShort: "HUL", // i18n-exempt: club code
      nextOpponentShortAr: "هال سيتي",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    // MID (4) — includes real flagged midfielder Saka (id: 12)
    {
      id: 366,
      code: 494595,
      webName: "Wirtz", // i18n-exempt: player surname
      webNameAr: "فيرتز",
      teamId: 14,
      teamCode: 14,
      teamShort: "LIV", // i18n-exempt: club code
      teamShortAr: "ليفربول",
      positionId: 3,
      gwPoints: 12,
      form: 8.8,
      selectedByPercent: 8.7,
      costChangeEvent: 1,
      isFlaggedOut: false,
      nextOpponentShort: "COV", // i18n-exempt: club code
      nextOpponentShortAr: "كوفنتري",
      nextIsHome: true,
      nextDifficulty: 1,
    },
    {
      id: 68,
      code: 201658,
      webName: "Tavernier", // i18n-exempt: player surname
      webNameAr: "تافيرنييه",
      teamId: 3,
      teamCode: 91,
      teamShort: "BOU", // i18n-exempt: club code
      teamShortAr: "بورنموث",
      positionId: 3,
      gwPoints: 8,
      form: 6.0,
      selectedByPercent: 33.3,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "HUL", // i18n-exempt: club code
      nextOpponentShortAr: "هال سيتي",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    {
      id: 40,
      code: 244850,
      webName: "Rogers", // i18n-exempt: player surname
      webNameAr: "روجرز",
      teamId: 6,
      teamCode: 8,
      teamShort: "CHE", // i18n-exempt: club code
      teamShortAr: "تشيلسي",
      positionId: 3,
      gwPoints: 7,
      form: 4.2,
      selectedByPercent: 54.6,
      costChangeEvent: 1,
      isFlaggedOut: false,
      nextOpponentShort: "EVE", // i18n-exempt: club code
      nextOpponentShortAr: "إيفرتون",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    {
      id: 12,
      code: 223340,
      webName: "Saka", // i18n-exempt: player surname
      webNameAr: "ساكا",
      teamId: 1,
      teamCode: 3,
      teamShort: "ARS", // i18n-exempt: club code
      teamShortAr: "أرسنال",
      positionId: 3,
      gwPoints: 0,
      form: 0,
      selectedByPercent: 18.4,
      costChangeEvent: 0,
      isFlaggedOut: true,
      nextOpponentShort: "SUN", // i18n-exempt: club code
      nextOpponentShortAr: "سندرلاند",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    // FWD (3)
    {
      id: 411,
      code: 223094,
      webName: "Haaland", // i18n-exempt: player surname
      webNameAr: "هالاند",
      teamId: 15,
      teamCode: 43,
      teamShort: "MCI", // i18n-exempt: club code
      teamShortAr: "مان سيتي",
      positionId: 4,
      gwPoints: 9,
      form: 5.5,
      selectedByPercent: 78.0,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "NEW", // i18n-exempt: club code
      nextOpponentShortAr: "نيوكاسل",
      nextIsHome: false,
      nextDifficulty: 3,
    },
    {
      id: 79,
      code: 444102,
      webName: "Evanilson", // i18n-exempt: player surname
      webNameAr: "إيفانيلسون",
      teamId: 3,
      teamCode: 91,
      teamShort: "BOU", // i18n-exempt: club code
      teamShortAr: "بورنموث",
      positionId: 4,
      gwPoints: 10,
      form: 7.5,
      selectedByPercent: 27.0,
      costChangeEvent: 1,
      isFlaggedOut: false,
      nextOpponentShort: "HUL", // i18n-exempt: club code
      nextOpponentShortAr: "هال سيتي",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    {
      id: 379,
      code: 219168,
      webName: "Isak", // i18n-exempt: player surname
      webNameAr: "إيزاك",
      teamId: 14,
      teamCode: 14,
      teamShort: "LIV", // i18n-exempt: club code
      teamShortAr: "ليفربول",
      positionId: 4,
      gwPoints: 8,
      form: 6.0,
      selectedByPercent: 26.7,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "COV", // i18n-exempt: club code
      nextOpponentShortAr: "كوفنتري",
      nextIsHome: true,
      nextDifficulty: 1,
    },
  ],
  bench: [
    // Bench 0: GKP
    {
      id: 385,
      code: 432720,
      webName: "Trafford", // i18n-exempt: player surname
      webNameAr: "ترافورد",
      teamId: 13,
      teamCode: 2,
      teamShort: "LEE", // i18n-exempt: club code
      teamShortAr: "ليدز",
      positionId: 1,
      gwPoints: 6,
      form: 6.0,
      selectedByPercent: 7.4,
      costChangeEvent: 1,
      isFlaggedOut: false,
      nextOpponentShort: "BHA", // i18n-exempt: club code
      nextOpponentShortAr: "برايتون",
      nextIsHome: false,
      nextDifficulty: 3,
    },
    // Bench 1: Sub 1 (MID — auto-subs in for flagged Saka)
    {
      id: 15,
      code: 184029,
      webName: "Ødegaard", // i18n-exempt: player surname
      webNameAr: "أوديغارد",
      teamId: 1,
      teamCode: 3,
      teamShort: "ARS", // i18n-exempt: club code
      teamShortAr: "أرسنال",
      positionId: 3,
      gwPoints: 10,
      form: 6.3,
      selectedByPercent: 16.7,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "SUN", // i18n-exempt: club code
      nextOpponentShortAr: "سندرلاند",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    // Bench 2: Sub 2 (DEF)
    {
      id: 112,
      code: 469142,
      webName: "Van Hecke", // i18n-exempt: player surname
      webNameAr: "فان هيكي",
      teamId: 19,
      teamCode: 6,
      teamShort: "TOT", // i18n-exempt: club code
      teamShortAr: "توتنهام",
      positionId: 2,
      gwPoints: 9,
      form: 8.0,
      selectedByPercent: 18.9,
      costChangeEvent: 1,
      isFlaggedOut: false,
      nextOpponentShort: "CRY", // i18n-exempt: club code
      nextOpponentShortAr: "كريستال بالاس",
      nextIsHome: true,
      nextDifficulty: 2,
    },
    // Bench 3: Sub 3 (DEF)
    {
      id: 330,
      code: 226182,
      webName: "Bogle", // i18n-exempt: player surname
      webNameAr: "بوجل",
      teamId: 13,
      teamCode: 2,
      teamShort: "LEE", // i18n-exempt: club code
      teamShortAr: "ليدز",
      positionId: 2,
      gwPoints: 6,
      form: 4.2,
      selectedByPercent: 11.7,
      costChangeEvent: 0,
      isFlaggedOut: false,
      nextOpponentShort: "BHA", // i18n-exempt: club code
      nextOpponentShortAr: "برايتون",
      nextIsHome: false,
      nextDifficulty: 3,
    },
  ],
  captainId: 411,
  viceCaptainId: 366,
  demoOutId: 12,
  demoInId: 15,
  captainPickId: 366,
  differentialPickId: 60,
};

/**
 * Assembles a 100% FPL-legal 15-player showcase squad (2 GKP, 5 DEF, 5 MID, 3 FWD,
 * max 3 per club) in a 3-4-3 lineup directly from synced Premier League players.
 * Falls back cleanly to FALLBACK_PITCH_SQUAD if the board lacks enough players.
 */
export function buildShowcaseSquad(
  boardPlayers: ReadonlyArray<PlayerBoardItem>
): PitchSquadState {
  if (boardPlayers.length < 30) {
    return FALLBACK_PITCH_SQUAD;
  }

  const byMomentum = [...boardPlayers].sort(
    (a, b) =>
      b.totalPoints - a.totalPoints || (b.form ?? 0) - (a.form ?? 0)
  );

  const clubCounts = new Map<number, number>();
  const usedIds = new Set<number>();

  const claimPlayer = (row: PlayerBoardItem): void => {
    usedIds.add(row.id);
    clubCounts.set(row.team.id, (clubCounts.get(row.team.id) ?? 0) + 1);
  };

  const canClaim = (row: PlayerBoardItem): boolean =>
    !usedIds.has(row.id) &&
    (clubCounts.get(row.team.id) ?? 0) < FPL_MAX_PER_CLUB;

  const takeForPosition = (
    posId: FplPositionId,
    count: number,
    preferAvailable: boolean
  ): PlayerBoardItem[] => {
    const picked: PlayerBoardItem[] = [];
    for (const row of byMomentum) {
      if (picked.length >= count) break;
      if (row.position.id !== posId) continue;
      if (preferAvailable && row.status !== "a") continue;
      if (!canClaim(row)) continue;

      picked.push(row);
      claimPlayer(row);
    }
    return picked;
  };

  // Pick a genuine flagged midfielder (e.g. Saka, Gakpo, Semenyo) for Scenario 1
  const realFlaggedMid =
    byMomentum.find(
      (row) =>
        row.position.id === 3 &&
        row.status !== "a" &&
        row.totalPoints > 20 &&
        canClaim(row)
    ) ?? null;

  if (realFlaggedMid) {
    claimPlayer(realFlaggedMid);
  }

  // Pick 1 genuine low-owned (<10%) high-form differential starter for Scenario 3
  const differentialCandidate =
    [...boardPlayers]
      .filter(
        (row) =>
          row.status === "a" &&
          (row.position.id === 2 || row.position.id === 3) &&
          (row.selectedByPercent ?? 99) < 10 &&
          (row.form ?? 0) >= 6 &&
          canClaim(row)
      )
      .sort((a, b) => (b.form ?? 0) - (a.form ?? 0))[0] ?? null;

  if (differentialCandidate) {
    claimPlayer(differentialCandidate);
  }

  const gkps = takeForPosition(1, FPL_SQUAD_QUOTA[1], true);

  const neededDefs =
    FPL_SQUAD_QUOTA[2] - (differentialCandidate?.position.id === 2 ? 1 : 0);
  const otherDefs = takeForPosition(2, neededDefs, true);
  const defs =
    differentialCandidate?.position.id === 2
      ? [differentialCandidate, ...otherDefs]
      : otherDefs;

  const neededFitMids =
    FPL_SQUAD_QUOTA[3] -
    (realFlaggedMid ? 1 : 0) -
    (differentialCandidate?.position.id === 3 ? 1 : 0);
  const otherMids = takeForPosition(3, neededFitMids, true);
  const fitMids =
    differentialCandidate?.position.id === 3
      ? [differentialCandidate, ...otherMids]
      : otherMids;

  const fwds = takeForPosition(4, FPL_SQUAD_QUOTA[4], true);

  if (
    gkps.length < FPL_SQUAD_QUOTA[1] ||
    defs.length < FPL_SQUAD_QUOTA[2] ||
    fitMids.length + (realFlaggedMid ? 1 : 0) < FPL_SQUAD_QUOTA[3] ||
    fwds.length < FPL_SQUAD_QUOTA[4]
  ) {
    return FALLBACK_PITCH_SQUAD;
  }

  const starterGk = mapBoardPlayer(gkps[0]!, 0, false);
  const benchGk = mapBoardPlayer(gkps[1]!, 1, false);

  const starterDefs = defs.slice(0, 3).map((p, idx) => mapBoardPlayer(p, idx));
  const benchDefs = defs
    .slice(3, 5)
    .map((p, idx) => mapBoardPlayer(p, idx + 3));

  const flaggedMidNode = realFlaggedMid
    ? mapBoardPlayer(realFlaggedMid, 0, true)
    : mapBoardPlayer(fitMids[3]!, 3, true);

  const benchMidRow = realFlaggedMid ? fitMids[3]! : fitMids[4]!;
  const benchMid: PitchSquadPlayer = {
    ...mapBoardPlayer(benchMidRow, 4, false),
    gwPoints: Math.max(9, deriveDeterministicGwPoints(benchMidRow, 4)),
  };

  const starterMids = [
    mapBoardPlayer(fitMids[0]!, 0),
    mapBoardPlayer(fitMids[1]!, 1),
    mapBoardPlayer(fitMids[2]!, 2),
    flaggedMidNode,
  ];

  const starterFwds = fwds.slice(0, 3).map((p, idx) => mapBoardPlayer(p, idx));

  const starters = [starterGk, ...starterDefs, ...starterMids, ...starterFwds];
  const bench = [benchGk, benchMid, ...benchDefs];
  const fullSquad = [...starters, ...bench];

  if (!isValidStartingXi(starters) || !isValidFullSquad(fullSquad)) {
    return FALLBACK_PITCH_SQUAD;
  }

  const fitOutfieldStarters = starters.filter(
    (p) => p.positionId !== 1 && !p.isFlaggedOut
  );
  const byPoints = [...fitOutfieldStarters].sort(
    (a, b) => b.gwPoints - a.gwPoints
  );
  const byForm = [...fitOutfieldStarters].sort(
    (a, b) => b.form - a.form || b.gwPoints - a.gwPoints
  );
  const byLowOwn = [...fitOutfieldStarters].sort(
    (a, b) => a.selectedByPercent - b.selectedByPercent || b.form - a.form
  );

  const captainId = starterFwds[0]?.id ?? byPoints[0]?.id ?? starterMids[0]!.id;
  const captainPickId =
    byForm.find((p) => p.id !== captainId)?.id ??
    byForm[0]?.id ??
    starterMids[0]!.id;
  const viceCaptainId =
    captainPickId !== captainId
      ? captainPickId
      : (byPoints[1]?.id ?? starterMids[0]!.id);
  const differentialPickId =
    differentialCandidate?.id ??
    byLowOwn.find((p) => p.id !== captainPickId)?.id ??
    starterDefs[0]!.id;

  return {
    starters,
    bench,
    captainId,
    viceCaptainId,
    demoOutId: flaggedMidNode.id,
    demoInId: benchMid.id,
    captainPickId,
    differentialPickId,
  };
}

/** Known compact football shorthands for ultra-long compound Premier League names. */
const COMPACT_NAME_SHORTHANDS: Record<string, string> = {
  "Alexander-Arnold": "Trent A-A", // i18n-exempt: compound surname shorthand
  "Dewsbury-Hall": "Dewsbury-H.", // i18n-exempt: compound surname shorthand
  "Calvert-Lewin": "Calvert-L.", // i18n-exempt: compound surname shorthand
  "Oxlade-Chamberlain": "Oxlade-C.", // i18n-exempt: compound surname shorthand
  "Gibbs-White": "Gibbs-W.", // i18n-exempt: compound surname shorthand
  "Wan-Bissaka": "Wan-B.", // i18n-exempt: compound surname shorthand
  "كالفيرت ليوين": "كالفيرت ل.", // i18n-exempt: compound surname shorthand
  "ديوسبري هول": "ديوسبري", // i18n-exempt: compound surname shorthand
};

export type PitchDisplayName = {
  label: string;
  sizeTier: "normal" | "medium" | "compact";
};

/**
 * Formats player names so standard FPL names render in full without ellipsis,
 * stepping down type cleanly across 3 tiers for medium (8-10 chars) and longer
 * names, and abbreviating only genuinely ultra-long compound surnames (> 12 chars).
 */
export function formatPitchDisplayName(
  rawName: string,
  locale: "ar" | "en"
): PitchDisplayName {
  const clean = rawName.trim();
  const known = COMPACT_NAME_SHORTHANDS[clean];
  if (known) {
    return {
      label: known,
      sizeTier: known.length <= 7 ? "normal" : known.length <= 10 ? "medium" : "compact",
    };
  }

  if (clean.length <= 7) {
    return { label: clean, sizeTier: "normal" };
  }

  if (clean.length <= 10) {
    return { label: clean, sizeTier: "medium" };
  }

  if (clean.length <= 12) {
    return { label: clean, sizeTier: "compact" };
  }

  if (clean.includes("-")) {
    const parts = clean.split("-").filter(Boolean);
    if (parts.length >= 2) {
      const first = parts[0]!;
      const second = parts[parts.length - 1]!;
      const shortened =
        first.length <= 9
          ? `${first}-${second[0]}.`
          : `${first[0]}.-${second}`;
      return { label: shortened, sizeTier: "compact" };
    }
  }

  if (clean.includes(" ")) {
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const first = parts[0]!;
      const last = parts[parts.length - 1]!;
      const shortened =
        locale === "ar"
          ? first.length <= 9
            ? // i18n-exempt: programmatic surname initial formatting
              `${first} ${last[0]}.`
            : last
          : // i18n-exempt: programmatic surname initial formatting
            `${first[0]}. ${last}`;
      return {
        label: shortened,
        sizeTier: shortened.length <= 10 ? "medium" : "compact",
      };
    }
  }

  return { label: clean, sizeTier: "compact" };
}

