import type { Prisma } from "@prisma/client";
import {
  CLUB_ELO_SNAPSHOT_KEY,
  parseClubEloSnapshot,
  type ClubEloEntry,
  type ClubEloSnapshot,
} from "@/lib/market-odds-types";
import { prisma } from "@/lib/prisma";

/**
 * Zero-cost (`$0`) ClubElo sync (`api.clubelo.com`) providing multi-season,
 * European-competition-aware Elo ratings for all 20 Premier League clubs.
 *
 * Used strictly as an optional long-horizon (`GW+2..GW+8`) club strength prior
 * alongside FPL fixture results — gracefully no-ops if ClubElo is temporarily slow.
 */

const CLUB_ELO_MIN_REFRESH_MS = 20 * 3_600_000;

const CLUB_ELO_ALIASES: Readonly<Record<string, readonly string[]>> = {
  arsenal: ["arsenal"],
  "aston villa": ["aston villa", "astonvilla"],
  bournemouth: ["bournemouth", "afc bournemouth"],
  brentford: ["brentford"],
  brighton: ["brighton", "brighton and hove albion", "brighton & hove albion"],
  burnley: ["burnley"],
  chelsea: ["chelsea"],
  "coventry city": ["coventry", "coventry city"],
  "crystal palace": ["crystal palace", "crystalpalace"],
  everton: ["everton"],
  fulham: ["fulham"],
  "hull city": ["hull", "hull city"],
  "ipswich town": ["ipswich", "ipswich town"],
  leeds: ["leeds", "leeds united"],
  leicester: ["leicester", "leicester city"],
  liverpool: ["liverpool"],
  luton: ["luton", "luton town"],
  "man city": ["man city", "manchester city", "mancity"],
  "man utd": ["man united", "man utd", "manchester united", "manunited"],
  newcastle: ["newcastle", "newcastle united"],
  "nott'm forest": ["forest", "nottingham forest", "nott'm forest", "nottm forest"],
  "sheffield utd": ["sheffield utd", "sheffield united"],
  southampton: ["southampton"],
  spurs: ["tottenham", "tottenham hotspur", "spurs"],
  sunderland: ["sunderland"],
  "west ham": ["west ham", "west ham united", "westham"],
  wolves: ["wolves", "wolverhampton", "wolverhampton wanderers"],
};

function normalizeClubToken(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’.&-]/g, " ")
    .replace(/\b(?:fc|afc)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function resolveDbTeamIdFromClubElo(
  eloClubName: string,
  teams: ReadonlyArray<{ id: number; name: string; shortName: string }>
): number | null {
  const norm = normalizeClubToken(eloClubName);
  if (!norm) return null;

  for (const t of teams) {
    const dbNorm = normalizeClubToken(t.name);
    if (norm === dbNorm) return t.id;
    const aliases = CLUB_ELO_ALIASES[t.name.toLowerCase()] ?? CLUB_ELO_ALIASES[dbNorm];
    if (aliases) {
      for (const al of aliases) {
        if (norm === normalizeClubToken(al)) return t.id;
      }
    }
    if (norm.length >= 5 && (dbNorm.includes(norm) || norm.includes(dbNorm))) {
      return t.id;
    }
  }
  return null;
}

export async function loadStoredClubEloSnapshot(): Promise<ClubEloSnapshot | null> {
  try {
    const row = await prisma.siteSetting.findUnique({
      where: { key: CLUB_ELO_SNAPSHOT_KEY },
      select: { value: true },
    });
    return row ? parseClubEloSnapshot(row.value) : null;
  } catch {
    return null;
  }
}

export async function syncClubEloSnapshot(options?: {
  force?: boolean;
  nowMs?: number;
}): Promise<{ updated: boolean; matchedClubs: number; asOfDate: string | null }> {
  const nowMs = options?.nowMs ?? Date.now();
  const existing = await loadStoredClubEloSnapshot();

  if (!options?.force && existing) {
    const prevMs = Date.parse(existing.updatedAt);
    if (Number.isFinite(prevMs) && nowMs - prevMs < CLUB_ELO_MIN_REFRESH_MS) {
      return {
        updated: false,
        matchedClubs: Object.keys(existing.eloByTeamId).length,
        asOfDate: existing.asOfDate,
      };
    }
  }

  const teams = await prisma.team.findMany({
    select: { id: true, name: true, shortName: true },
  });
  if (teams.length === 0) {
    return { updated: false, matchedClubs: 0, asOfDate: null };
  }

  // Try today UTC, then yesterday UTC (ClubElo updates daily around midnight CET)
  const candidateDates = [0, 1].map((daysAgo) =>
    new Date(nowMs - daysAgo * 86_400_000).toISOString().slice(0, 10)
  );

  let csvText = "";
  let usedDate = "";
  for (const dateStr of candidateDates) {
    for (const protocol of ["https", "http"] as const) {
      try {
        const res = await fetch(`${protocol}://api.clubelo.com/${dateStr}`, {
          headers: { "user-agent": "DoctorFPL/1.0" },
          signal: AbortSignal.timeout(7000),
        });
        if (res.ok) {
          const txt = await res.text();
          if (txt.includes(",ENG,") && txt.length > 500) {
            csvText = txt;
            usedDate = dateStr;
            break;
          }
        }
      } catch {
        // Non-fatal: try next protocol/date or fall back cleanly to existing snapshot
      }
    }
    if (csvText) break;
  }

  if (!csvText) {
    return {
      updated: false,
      matchedClubs: existing ? Object.keys(existing.eloByTeamId).length : 0,
      asOfDate: existing?.asOfDate ?? null,
    };
  }

  const eloByTeamId: Record<number, ClubEloEntry> = {};
  const lines = csvText.split(/\r?\n/);
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]?.trim();
    if (!line) continue;
    const cols = line.split(",");
    if (cols.length < 5) continue;
    const rankStr = cols[0]?.trim() ?? "";
    const clubName = cols[1]?.trim() ?? "";
    const country = cols[2]?.trim() ?? "";
    const eloNum = Number(cols[4]?.trim() ?? "");
    if (country !== "ENG" || !Number.isFinite(eloNum) || eloNum < 1000 || eloNum > 2500) {
      continue;
    }
    const teamId = resolveDbTeamIdFromClubElo(clubName, teams);
    if (teamId === null) continue;
    const rankNum = Number(rankStr);
    eloByTeamId[teamId] = {
      elo: Math.round(eloNum * 10) / 10,
      rank: Number.isFinite(rankNum) && rankNum > 0 ? Math.trunc(rankNum) : null,
      clubName,
    };
  }

  const matchedClubs = Object.keys(eloByTeamId).length;
  if (matchedClubs < 10) {
    return {
      updated: false,
      matchedClubs,
      asOfDate: existing?.asOfDate ?? null,
    };
  }

  const snapshot: ClubEloSnapshot = {
    version: 1,
    updatedAt: new Date(nowMs).toISOString(),
    asOfDate: usedDate,
    eloByTeamId,
  };

  await prisma.siteSetting.upsert({
    where: { key: CLUB_ELO_SNAPSHOT_KEY },
    create: {
      key: CLUB_ELO_SNAPSHOT_KEY,
      value: snapshot as unknown as Prisma.InputJsonValue,
    },
    update: {
      value: snapshot as unknown as Prisma.InputJsonValue,
    },
  });

  return { updated: true, matchedClubs, asOfDate: usedDate };
}
