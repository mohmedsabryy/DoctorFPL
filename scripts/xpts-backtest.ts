import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * DoctorFPL Walk-Forward Out-of-Sample Backtest & Diversity Benchmark (`scripts/xpts-backtest.ts`).
 *
 * Strictly leak-free evaluation across GW6..GW15 (for each target GW `t`,
 * club strengths, player cumulative stats, EWMA history, and recent minutes
 * are reconstructed ONLY from finished fixtures strictly `< t`), paired with
 * a live GW16 pool-diversity & key-player diagnostic report.
 *
 * Run with: `npx tsx scripts/xpts-backtest.ts`
 */

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return 0;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]!; sy += ys[i]!; }
  const mx = sx / n, my = sy / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - mx;
    const dy = ys[i]! - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  return dx2 > 0 && dy2 > 0 ? num / Math.sqrt(dx2 * dy2) : 0;
}

function spearman(xs: number[], ys: number[]): number {
  const rank = (arr: number[]) => {
    const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const r = new Array<number>(arr.length);
    for (let i = 0; i < idx.length; ) {
      let j = i;
      while (j + 1 < idx.length && idx[j + 1]!.v === idx[i]!.v) j++;
      const avgRank = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[idx[k]!.i] = avgRank;
      i = j + 1;
    }
    return r;
  };
  return pearson(rank(xs), rank(ys));
}

async function main(): Promise<void> {
  const { prisma } = await import("../src/lib/prisma");
  const {
    calculatePlayerNextGwXpts,
    computeIterativeClubStrengths,
    computeLeagueStrengthAverages,
  } = await import("../src/lib/xpts");
  const { queryPlannerDataset } = await import("../src/server/services/planner");
  const {
    computeLeagueCaptaincyBoard,
    computeDoctorSuggest,
    suggestSmartTransfers,
    buildDefaultStarterDraft,
    simulatePlannerHorizon,
    getPlayerGwXpts,
    getPlayerHorizonXpts,
    getPlayerGwHaulProb,
  } = await import("../src/lib/planner-engine");
  const { resolveUpcomingOpenGameweekId } = await import("../src/lib/fdr-model");

  const [players, teams, fixtures, allStats] = await Promise.all([
    prisma.player.findMany({
      orderBy: { id: "asc" },
      include: { team: true, position: true },
    }),
    prisma.team.findMany({ orderBy: { id: "asc" } }),
    prisma.fixture.findMany({
      orderBy: [{ gameweekId: "asc" }, { kickoffTime: "asc" }, { id: "asc" }],
      include: {
        homeTeam: { select: { id: true, code: true, shortName: true } },
        awayTeam: { select: { id: true, code: true, shortName: true } },
      },
    }),
    prisma.playerGameweekStat.findMany({
      where: { gameweekId: { lte: 15 } },
      orderBy: [{ gameweekId: "asc" }, { fixtureId: "asc" }],
    }),
  ]);

  const playerById = new Map(players.map((p) => [p.id, p]));
  const fixtureById = new Map(fixtures.map((f) => [f.id, f]));
  const statsByPlayer = new Map<number, typeof allStats>();
  const fixtureTeamXg = new Map<number, Map<number, number>>();
  for (const s of allStats) {
    const arr = statsByPlayer.get(s.playerId) ?? [];
    arr.push(s);
    statsByPlayer.set(s.playerId, arr);

    const p = playerById.get(s.playerId);
    const xg = Number(s.expectedGoals ?? 0);
    if (p && xg > 0) {
      let byTeam = fixtureTeamXg.get(s.fixtureId);
      if (!byTeam) {
        byTeam = new Map();
        fixtureTeamXg.set(s.fixtureId, byTeam);
      }
      byTeam.set(p.teamId, (byTeam.get(p.teamId) ?? 0) + xg);
    }
  }

  type EvalRow = {
    gw: number;
    playerId: number;
    pos: number;
    cost: number;
    pred: number;
    actual: number;
    predHaul: number;
    actualHaul: number;
    actualMins: number;
  };

  const allEval: EvalRow[] = [];
  const capTop1Actual: number[] = [];
  const capTop3Actual: number[] = [];
  const top10Actual: number[] = [];

  for (let targetGw = 6; targetGw <= 15; targetGw++) {
    const prevFixtures = fixtures.filter(
      (f) => f.finished && f.gameweekId !== null && f.gameweekId < targetGw
    );
    const targetFixtures = fixtures.filter((f) => f.gameweekId === targetGw);

    const clubRec = new Map<
      number,
      {
        hp: number; hgf: number; hga: number;
        ap: number; agf: number; aga: number;
        pts: number; recent: Array<{ gf: number; ga: number; pts: number }>;
      }
    >();
    const clubFinishedFx = new Map<number, number[]>();
    const samples: Array<{
      homeTeamId: number;
      awayTeamId: number;
      gameweekId: number | null;
      homeGoals: number;
      awayGoals: number;
      homeXg: number;
      awayXg: number;
    }> = [];

    for (const fx of prevFixtures) {
      if (fx.homeScore === null || fx.awayScore === null) continue;
      const hPts = fx.homeScore > fx.awayScore ? 3 : fx.homeScore === fx.awayScore ? 1 : 0;
      const aPts = fx.awayScore > fx.homeScore ? 3 : fx.awayScore === fx.homeScore ? 1 : 0;

      const hr = clubRec.get(fx.homeTeamId) ?? { hp: 0, hgf: 0, hga: 0, ap: 0, agf: 0, aga: 0, pts: 0, recent: [] };
      hr.hp++; hr.hgf += fx.homeScore; hr.hga += fx.awayScore; hr.pts += hPts;
      hr.recent.push({ gf: fx.homeScore, ga: fx.awayScore, pts: hPts });
      clubRec.set(fx.homeTeamId, hr);

      const ar = clubRec.get(fx.awayTeamId) ?? { hp: 0, hgf: 0, hga: 0, ap: 0, agf: 0, aga: 0, pts: 0, recent: [] };
      ar.ap++; ar.agf += fx.awayScore; ar.aga += fx.homeScore; ar.pts += aPts;
      ar.recent.push({ gf: fx.awayScore, ga: fx.homeScore, pts: aPts });
      clubRec.set(fx.awayTeamId, ar);

      const hFxList = clubFinishedFx.get(fx.homeTeamId) ?? [];
      hFxList.push(fx.id);
      clubFinishedFx.set(fx.homeTeamId, hFxList);

      const aFxList = clubFinishedFx.get(fx.awayTeamId) ?? [];
      aFxList.push(fx.id);
      clubFinishedFx.set(fx.awayTeamId, aFxList);

      const byTeam = fixtureTeamXg.get(fx.id);
      samples.push({
        homeTeamId: fx.homeTeamId,
        awayTeamId: fx.awayTeamId,
        gameweekId: fx.gameweekId,
        homeGoals: fx.homeScore,
        awayGoals: fx.awayScore,
        homeXg: byTeam?.get(fx.homeTeamId) ?? 0,
        awayXg: byTeam?.get(fx.awayTeamId) ?? 0,
      });
    }

    const clubXgTot = new Map<number, number>();
    const clubXaTot = new Map<number, number>();
    const clubXgiTot = new Map<number, number>();
    for (const p of players) {
      const prevRows = (statsByPlayer.get(p.id) ?? []).filter((r) => r.gameweekId < targetGw);
      let xg = 0, xa = 0;
      for (const r of prevRows) {
        xg += Number(r.expectedGoals ?? 0);
        xa += Number(r.expectedAssists ?? 0);
      }
      clubXgTot.set(p.teamId, (clubXgTot.get(p.teamId) ?? 0) + xg);
      clubXaTot.set(p.teamId, (clubXaTot.get(p.teamId) ?? 0) + xa);
      clubXgiTot.set(p.teamId, (clubXgiTot.get(p.teamId) ?? 0) + xg + xa);
    }

    const clubInputs = teams.map((t) => {
      const r = clubRec.get(t.id);
      const raw = (t.raw ?? {}) as Record<string, unknown>;
      const last5 = r ? r.recent.slice(-5) : [];
      return {
        id: t.id,
        strength: t.strength,
        strengthAttackHome: t.strengthAttackHome,
        strengthAttackAway: t.strengthAttackAway,
        strengthDefHome: t.strengthDefHome,
        strengthDefAway: t.strengthDefAway,
        rawOverallHome: Number(raw.strength_overall_home ?? t.strength),
        rawOverallAway: Number(raw.strength_overall_away ?? t.strength),
        homePlayed: r?.hp ?? 0,
        homeGoalsFor: r?.hgf ?? 0,
        homeGoalsAgainst: r?.hga ?? 0,
        awayPlayed: r?.ap ?? 0,
        awayGoalsFor: r?.agf ?? 0,
        awayGoalsAgainst: r?.aga ?? 0,
        teamTotalXg: clubXgTot.get(t.id) ?? 0,
        teamTotalXgc: 0,
        seasonPoints: r?.pts ?? 0,
        recent5Played: last5.length,
        recent5GoalsFor: last5.reduce((s, m) => s + m.gf, 0),
        recent5GoalsAgainst: last5.reduce((s, m) => s + m.ga, 0),
        recent5Points: last5.reduce((s, m) => s + m.pts, 0),
      };
    });

    const strengthMap = computeIterativeClubStrengths(clubInputs, samples);
    const averages = computeLeagueStrengthAverages(strengthMap.values());

    const gwPreds: EvalRow[] = [];

    for (const p of players) {
      const pRows = statsByPlayer.get(p.id) ?? [];
      const prevRows = pRows.filter((r) => r.gameweekId < targetGw);
      const targetRows = pRows.filter((r) => r.gameweekId === targetGw);
      if (targetRows.length === 0) continue;

      const actualMins = targetRows.reduce((s, r) => s + r.minutes, 0);
      const actualPts = targetRows.reduce((s, r) => s + r.points, 0);
      if (actualMins <= 0) continue;

      let mins = 0, starts = 0, goals = 0, assists = 0, xg = 0, xa = 0, defcon = 0, bonus = 0;
      const fxMinMap = new Map<number, number>();
      for (const r of prevRows) {
        mins += r.minutes;
        if (r.minutes >= 60) starts += 1;
        goals += r.goals;
        assists += r.assists;
        xg += Number(r.expectedGoals ?? 0);
        xa += Number(r.expectedAssists ?? 0);
        defcon += r.defcon ?? 0;
        bonus += r.bonus;
        fxMinMap.set(r.fixtureId, r.minutes);
      }
      const seasonMinFrac = p.minutes > 0 ? Math.min(1, mins / p.minutes) : 0;
      const saves = Math.round(p.saves * seasonMinFrac);
      const yc = Math.round(p.yellowCards * seasonMinFrac);
      const rc = Math.round(p.redCards * seasonMinFrac);

      if (mins < 180) continue;

      const teamFin = (clubFinishedFx.get(p.teamId) ?? []).length;
      const last6Fx = (clubFinishedFx.get(p.teamId) ?? []).slice(-6);
      const recentClubMinutes = last6Fx.map((fid) => fxMinMap.get(fid) ?? 0);

      const last5Start = targetGw - 5;
      const spark: [number | null, number | null, number | null, number | null, number | null] = [null, null, null, null, null];
      let recentFormSum = 0;
      let recentFormCount = 0;
      for (const r of prevRows) {
        if (r.gameweekId >= last5Start) {
          const idx = r.gameweekId - last5Start;
          if (idx >= 0 && idx < 5) {
            spark[idx] = (spark[idx] ?? 0) + r.points;
          }
          recentFormSum += r.points;
          recentFormCount += 1;
        }
      }
      const form = recentFormCount > 0 ? recentFormSum / Math.min(5, targetGw - 1) : 0;

      const nextFx = targetFixtures
        .filter((f) => f.homeTeamId === p.teamId || f.awayTeamId === p.teamId)
        .map((f) => {
          const isHome = f.homeTeamId === p.teamId;
          return {
            fixtureId: f.id,
            gameweekId: targetGw,
            kickoffTime: f.kickoffTime ? f.kickoffTime.toISOString() : null,
            opponent: isHome ? f.awayTeam : f.homeTeam,
            isHome,
            difficulty: isHome ? f.teamHDifficulty : f.teamADifficulty,
          };
        });
      if (nextFx.length === 0) continue;

      const raw = (p.raw ?? {}) as Record<string, unknown>;
      const penOrder = typeof raw.penalties_order === "number" && raw.penalties_order > 0 ? raw.penalties_order : null;
      const corOrder = typeof raw.corners_and_indirect_freekicks_order === "number" && raw.corners_and_indirect_freekicks_order > 0 ? raw.corners_and_indirect_freekicks_order : null;
      const fkOrder = typeof raw.direct_freekicks_order === "number" && raw.direct_freekicks_order > 0 ? raw.direct_freekicks_order : null;
      const costAtGw = targetRows[0]?.value && targetRows[0].value > 0 ? targetRows[0].value : p.nowCost;

      const bd = calculatePlayerNextGwXpts(
        {
          positionId: p.positionId,
          teamId: p.teamId,
          nowCost: costAtGw,
          status: "a",
          chanceOfPlaying: 100,
          minutes: mins,
          starts,
          teamFinishedFixtures: teamFin,
          form,
          eventPoints: prevRows[prevRows.length - 1]?.points ?? null,
          formSpark: spark,
          goalsScored: goals,
          assists,
          expectedGoals: xg,
          expectedAssists: xa,
          defcon,
          saves,
          bonus,
          yellowCards: yc,
          redCards: rc,
          penaltiesOrder: penOrder,
          nextFixtures: nextFx,
          openGameweekId: targetGw,
          latestFinishedGwId: targetGw - 1,
          gwHistory: prevRows.map((r) => {
            const fxMeta = fixtureById.get(r.fixtureId);
            const matchedHome = fxMeta && fxMeta.homeTeamId === p.teamId;
            const matchedAway = fxMeta && fxMeta.awayTeamId === p.teamId;
            return {
              gameweekId: r.gameweekId,
              fixtureId: r.fixtureId,
              minutes: r.minutes,
              points: r.points,
              goals: r.goals,
              assists: r.assists,
              cleanSheet: r.cleanSheet,
              defcon: r.defcon ?? 0,
              expectedGoals: Number(r.expectedGoals ?? 0),
              expectedAssists: Number(r.expectedAssists ?? 0),
              bps: r.bps,
              bonus: r.bonus,
              ...(matchedHome
                ? { opponentId: fxMeta.awayTeamId, isHome: true }
                : matchedAway
                  ? { opponentId: fxMeta.homeTeamId, isHome: false }
                  : {}),
            };
          }),
          recentClubMinutes,
          clubTotalXgi: clubXgiTot.get(p.teamId) ?? 0,
          clubTotalXg: clubXgTot.get(p.teamId) ?? 0,
          clubTotalXa: clubXaTot.get(p.teamId) ?? 0,
          rawSignals: {
            cornersOrder: corOrder,
            freekicksOrder: fkOrder,
          },
        },
        targetGw,
        strengthMap,
        averages
      );

      const row: EvalRow = {
        gw: targetGw,
        playerId: p.id,
        pos: p.positionId,
        cost: costAtGw,
        pred: bd.total,
        actual: actualPts,
        predHaul: bd.haulProb ?? 0,
        actualHaul: actualPts >= 10 ? 1 : 0,
        actualMins,
      };
      gwPreds.push(row);
      allEval.push(row);
    }

    const sortedAtt = [...gwPreds]
      .filter((r) => r.pos >= 3)
      .sort((a, b) => b.pred - a.pred);
    const sortedAll = [...gwPreds].sort((a, b) => b.pred - a.pred);
    if (sortedAtt[0]) capTop1Actual.push(sortedAtt[0].actual);
    if (sortedAtt.length >= 3) {
      capTop3Actual.push((sortedAtt[0]!.actual + sortedAtt[1]!.actual + sortedAtt[2]!.actual) / 3);
    }
    if (sortedAll.length >= 10) {
      top10Actual.push(sortedAll.slice(0, 10).reduce((s, r) => s + r.actual, 0) / 10);
    }
  }

  const starters60 = allEval.filter((r) => r.actualMins >= 60);
  const metricsFor = (rows: EvalRow[]) => {
    const n = rows.length;
    const preds = rows.map((r) => r.pred);
    const acts = rows.map((r) => r.actual);
    const mae = rows.reduce((s, r) => s + Math.abs(r.pred - r.actual), 0) / n;
    const rmse = Math.sqrt(rows.reduce((s, r) => s + (r.pred - r.actual) ** 2, 0) / n);
    const meanPred = preds.reduce((s, v) => s + v, 0) / n;
    const meanAct = acts.reduce((s, v) => s + v, 0) / n;
    const bias = meanPred - meanAct;
    const haulPred = (rows.reduce((s, r) => s + r.predHaul, 0) / n) * 100;
    const haulAct = (rows.reduce((s, r) => s + r.actualHaul, 0) / n) * 100;
    const haulBrier = rows.reduce((s, r) => s + (r.predHaul - r.actualHaul) ** 2, 0) / n;
    return {
      N: n,
      ActMean: Number(meanAct.toFixed(2)),
      PredMean: Number(meanPred.toFixed(2)),
      Bias: Number(bias.toFixed(2)),
      MAE: Number(mae.toFixed(3)),
      RMSE: Number(rmse.toFixed(3)),
      Pearson: Number(pearson(preds, acts).toFixed(4)),
      Spearman: Number(spearman(preds, acts).toFixed(4)),
      "ActHaul%": Number(haulAct.toFixed(1)),
      "PredHaul%": Number(haulPred.toFixed(1)),
      HaulBrier: Number(haulBrier.toFixed(4)),
    };
  };

  console.log("=== WALK-FORWARD OUT-OF-SAMPLE BACKTEST (GW6..GW15) ===");
  console.table([
    { Segment: "All Active (played >=1m)", ...metricsFor(allEval) },
    { Segment: "Starters (played >=60m)", ...metricsFor(starters60) },
  ]);

  console.log("\n=== BY POSITION (Played >=60m, GW6..GW15) ===");
  const posNames: Record<number, string> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };
  console.table(
    [1, 2, 3, 4].map((pos) => ({
      Pos: posNames[pos],
      ...metricsFor(starters60.filter((r) => r.pos === pos)),
    }))
  );

  console.log("\n=== BY PRICE TIER (Played >=60m, GW6..GW15) ===");
  const priceTiers = [
    { label: "Budget (<5.0)", min: 0, max: 49 },
    { label: "Low (5.0-5.9)", min: 50, max: 59 },
    { label: "Mid (6.0-7.4)", min: 60, max: 74 },
    { label: "Upper (7.5-8.9)", min: 75, max: 89 },
    { label: "Premium (9.0+)", min: 90, max: 999 },
  ];
  console.table(
    priceTiers.map((t) => ({
      Tier: t.label,
      ...metricsFor(starters60.filter((r) => r.cost >= t.min && r.cost <= t.max)),
    }))
  );

  const avg = (arr: number[]) =>
    arr.length > 0 ? (arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2) : "-";
  console.log("\n=== TOP PICKS HARVEST (GW6..GW15 AVG ACTUAL PTS/GW) ===");
  console.log({
    top1AttackerActualAvg: avg(capTop1Actual),
    top3AttackersActualAvg: avg(capTop3Actual),
    top10OverallActualAvg: avg(top10Actual),
  });

  // Live GW16 Diagnostic Summary
  const fresh = await queryPlannerDataset();
  const ds = fresh.data!;
  const gw = resolveUpcomingOpenGameweekId(ds.gameweeks);
  const byGw = [...ds.players].sort((a, b) => getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw));
  const byH5 = [...ds.players].sort((a, b) => getPlayerHorizonXpts(b, gw, 5) - getPlayerHorizonXpts(a, gw, 5));
  const capBoard = computeLeagueCaptaincyBoard({ dataset: ds, gwId: gw });

  console.log(`\n=== LIVE GW${gw} TOP 15 (1-GW xP) ===`);
  console.table(
    byGw.slice(0, 15).map((p, i) => ({
      "#": i + 1,
      Player: p.webName,
      Club: p.team.shortName,
      Pos: p.position.shortName,
      "£": (p.nowCost / 10).toFixed(1),
      GWxP: getPlayerGwXpts(p, gw),
      "5GW": getPlayerHorizonXpts(p, gw, 5),
      Haul: `${Math.round(getPlayerGwHaulProb(p, gw) * 100)}%`,
      State: p.tacticalProfile?.formState,
    }))
  );

  console.log(`\n=== LIVE GW${gw} TOP 15 (5-GW xP) ===`);
  console.table(
    byH5.slice(0, 15).map((p, i) => ({
      "#": i + 1,
      Player: p.webName,
      Club: p.team.shortName,
      Pos: p.position.shortName,
      "£": (p.nowCost / 10).toFixed(1),
      GWxP: getPlayerGwXpts(p, gw),
      "5GW": getPlayerHorizonXpts(p, gw, 5),
      State: p.tacticalProfile?.formState,
    }))
  );

  console.log(`\n=== LIVE GW${gw} CAPTAINCY BOARD ===`);
  console.log(
    "Featured:",
    capBoard.featured.map(
      (p) => `${p.webName}(${p.team.shortName},${p.position.shortName},xP=${getPlayerGwXpts(p, gw)},haul=${Math.round(getPlayerGwHaulProb(p, gw) * 100)}%)`
    )
  );
  console.log(
    "Extra:",
    capBoard.extraOptions.map(
      (p) => `${p.webName}(${p.team.shortName},${p.position.shortName},xP=${getPlayerGwXpts(p, gw)},haul=${Math.round(getPlayerGwHaulProb(p, gw) * 100)}%)`
    )
  );

  const keyNames = [
    "Haaland", "Ødegaard", "Groß", "De Cuyper", "Vuskovic", "Tavernier",
    "Evanilson", "Calvert-Lewin", "Palmer", "Rogers", "Rudoni", "Belloumi",
    "Mukiele", "N.Jackson", "Wirtz", "Isak", "B.Fernandes", "Mateta",
  ];
  const gwRankMap = new Map(byGw.map((p, i) => [p.id, i + 1]));
  const h5RankMap = new Map(byH5.map((p, i) => [p.id, i + 1]));
  console.log(`\n=== LIVE GW${gw} KEY PLAYER SCORECARD ===`);
  console.table(
    keyNames
      .map((n) => ds.players.find((p) => p.webName === n))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => ({
        Player: p.webName,
        Club: p.team.shortName,
        Pos: p.position.shortName,
        "£": (p.nowCost / 10).toFixed(1),
        GW16: getPlayerGwXpts(p, gw),
        "#GW": gwRankMap.get(p.id),
        "5GW": getPlayerHorizonXpts(p, gw, 5),
        "#5G": h5RankMap.get(p.id),
        Haul: `${Math.round(getPlayerGwHaulProb(p, gw) * 100)}%`,
        State: p.tacticalProfile?.formState,
      }))
  );

  // Sample realistic squad Doctor Suggest diversity check
  const draft = buildDefaultStarterDraft(ds.players, gw);
  const sampleNames = ["Verbruggen", "Trafford", "Gabriel", "Van Hecke", "Gvardiol", "Bogle", "Hill", "Palmer", "Rogers", "Mbeumo", "Tavernier", "Manzambi", "Haaland", "Evanilson", "Calvert-Lewin"];
  const sampleSquad = sampleNames
    .map((n) => ds.players.find((p) => p.webName === n))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  if (sampleSquad.length === 15) {
    const customDraft = {
      ...draft,
      initialBank: 18,
      initialFreeTransfers: 2,
      initialSquad: sampleSquad.map((p) => ({ id: p.id, purchasePrice: p.nowCost })),
      initialLineup: {
        starterIds: sampleSquad.slice(0, 11).map((p) => p.id),
        benchIds: sampleSquad.slice(11).map((p) => p.id),
        captainId: sampleSquad.find((p) => p.webName === "Haaland")?.id ?? null,
        viceCaptainId: sampleSquad.find((p) => p.webName === "Tavernier")?.id ?? null,
      },
    };
    const sim = simulatePlannerHorizon(customDraft, ds);
    const st = sim.get(gw)!;
    const doc = computeDoctorSuggest({ gwState: st, dataset: ds, horizonGws: 5 });
    const smart = suggestSmartTransfers({ gwState: st, dataset: ds });
    console.log("\n=== SAMPLE SQUAD DOCTOR SUGGEST ===");
    console.log("Combo plans:", doc.comboPlans.map((c) => c.legs.map((l) => `${l.outPlayer.player.webName}->${l.inPlayer.webName}`).join(" + ")));
    console.log("Single alts:", doc.singleAlternatives.map((l) => `${l.outPlayer.player.webName}->${l.inPlayer.webName}`));
    console.log("Smart transfers:", smart.map((s) => `${s.outPlayer.player.webName}->${s.inPlayer.webName}(${s.reasonKind})`));
    console.log("Popular targets:", doc.popularTargets.map((p) => `${p.webName}(${p.team.shortName},${p.position.shortName})`));
  }

  await prisma.$disconnect();
}

void main();
