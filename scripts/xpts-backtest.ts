import { loadEnvFile } from "./load-env";

loadEnvFile(".env");

/**
 * DoctorFPL Strict Zero-Leakage Walk-Forward Out-of-Sample Backtest (`scripts/xpts-backtest.ts`).
 *
 * Evaluates GW6..GW15 using ONLY past results `< targetGw` with ZERO present-day
 * club strength leakage (`strength: 3, strengthAttackHome: 0`), tracking BOTH
 * all eligible players (including DNPs) and played/starter segments across:
 * - Points accuracy: MAE, FormMAE, RMSE, Bias, Pearson, Spearman
 * - Tail & CS calibration: HaulBrier (10+), Brier8, Brier15, CleanSheetBrier
 * - Minutes & DEFCON accuracy: MinutesMAE, SixtyBrier, DefconMAE
 * - Practical FPL harvest: Top-1 Attacker, Top-3 Attackers, Top-10 Overall actual pts/GW
 *
 * Run with: `npm run xpts:backtest`
 */

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i]!;
    sy += ys[i]!;
  }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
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
  const { loadHistoricalMatchEvidence } = await import(
    "../src/server/services/match-starts"
  );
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

  const [players, teams, fixtures, allStats, evidence] = await Promise.all([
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
    loadHistoricalMatchEvidence(Array.from({ length: 15 }, (_, i) => i + 1)),
  ]);

  const playerById = new Map(players.map((p) => [p.id, p]));
  const fixtureById = new Map(fixtures.map((f) => [f.id, f]));
  const playingByFixture = new Map<number, number>();
  const statsByPlayer = new Map<number, typeof allStats>();
  const fixtureTeamXg = new Map<number, Map<number, number>>();

  for (const s of allStats) {
    if (s.minutes > 0) {
      playingByFixture.set(s.fixtureId, (playingByFixture.get(s.fixtureId) ?? 0) + 1);
    }
    const arr = statsByPlayer.get(s.playerId) ?? [];
    arr.push(s);
    statsByPlayer.set(s.playerId, arr);

    const p = playerById.get(s.playerId);
    const fx = fixtureById.get(s.fixtureId);
    const xg = Number(s.expectedGoals ?? 0);
    if (p && fx && xg > 0) {
      const side = evidence.historicalSides.get(`${s.playerId}/${s.fixtureId}`);
      const tid =
        side !== undefined
          ? side
            ? fx.homeTeamId
            : fx.awayTeamId
          : p.teamId === fx.homeTeamId || p.teamId === fx.awayTeamId
            ? p.teamId
            : undefined;
      if (tid !== undefined) {
        let byTeam = fixtureTeamXg.get(s.fixtureId);
        if (!byTeam) {
          byTeam = new Map();
          fixtureTeamXg.set(s.fixtureId, byTeam);
        }
        byTeam.set(tid, (byTeam.get(tid) ?? 0) + xg);
      }
    }
  }

  type EvalRow = {
    gw: number;
    playerId: number;
    pos: number;
    cost: number;
    pred: number;
    actual: number;
    baseline: number;
    predHaul: number;
    tails?: [number, number];
    actualHaul: number;
    actualMins: number;
    expectedMins: number;
    predictedSixty: number;
    actualSixty: number;
    predictedDefcon: number;
    actualDefcon: number | null;
  };

  const allEval: EvalRow[] = [];
  let csBrierSum = 0;
  let csCount = 0;
  const capTop1Actual: number[] = [];
  const capTop3Actual: number[] = [];
  const top10Actual: number[] = [];
  const baselineTop10: number[] = [];

  for (let targetGw = 6; targetGw <= 15; targetGw++) {
    const prevFixtures = fixtures.filter(
      (f) => f.finished && f.gameweekId !== null && f.gameweekId < targetGw
    );
    const targetFixtures = fixtures.filter((f) => f.gameweekId === targetGw);
    if (
      targetFixtures.length === 0 ||
      [...prevFixtures, ...targetFixtures].some(
        (fx) => !fx.finished || (playingByFixture.get(fx.id) ?? 0) < 22
      )
    ) {
      throw new Error(`Missing fixture data for GW${targetGw} or its history`);
    }

    const clubRec = new Map<
      number,
      {
        hp: number;
        hgf: number;
        hga: number;
        ap: number;
        agf: number;
        aga: number;
        pts: number;
        recent: Array<{ gf: number; ga: number; pts: number }>;
      }
    >();
    const clubFinishedFx = new Map<number, number[]>();
    const clubLastKo = new Map<number, number>();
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

      const hr = clubRec.get(fx.homeTeamId) ?? {
        hp: 0,
        hgf: 0,
        hga: 0,
        ap: 0,
        agf: 0,
        aga: 0,
        pts: 0,
        recent: [],
      };
      hr.hp++;
      hr.hgf += fx.homeScore;
      hr.hga += fx.awayScore;
      hr.pts += hPts;
      hr.recent.push({ gf: fx.homeScore, ga: fx.awayScore, pts: hPts });
      clubRec.set(fx.homeTeamId, hr);

      const ar = clubRec.get(fx.awayTeamId) ?? {
        hp: 0,
        hgf: 0,
        hga: 0,
        ap: 0,
        agf: 0,
        aga: 0,
        pts: 0,
        recent: [],
      };
      ar.ap++;
      ar.agf += fx.awayScore;
      ar.aga += fx.homeScore;
      ar.pts += aPts;
      ar.recent.push({ gf: fx.awayScore, ga: fx.homeScore, pts: aPts });
      clubRec.set(fx.awayTeamId, ar);

      const hFxList = clubFinishedFx.get(fx.homeTeamId) ?? [];
      hFxList.push(fx.id);
      clubFinishedFx.set(fx.homeTeamId, hFxList);

      const aFxList = clubFinishedFx.get(fx.awayTeamId) ?? [];
      aFxList.push(fx.id);
      clubFinishedFx.set(fx.awayTeamId, aFxList);

      if (fx.kickoffTime) {
        const ko = fx.kickoffTime.getTime();
        clubLastKo.set(fx.homeTeamId, ko);
        clubLastKo.set(fx.awayTeamId, ko);
      }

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
      const prevRows = (statsByPlayer.get(p.id) ?? []).filter(
        (r) => r.gameweekId < targetGw
      );
      let xg = 0;
      let xa = 0;
      for (const r of prevRows) {
        xg += Number(r.expectedGoals ?? 0);
        xa += Number(r.expectedAssists ?? 0);
      }
      clubXgTot.set(p.teamId, (clubXgTot.get(p.teamId) ?? 0) + xg);
      clubXaTot.set(p.teamId, (clubXaTot.get(p.teamId) ?? 0) + xa);
      clubXgiTot.set(p.teamId, (clubXgiTot.get(p.teamId) ?? 0) + xg + xa);
    }

    // Strict zero-leakage: NEVER backfill present-day club ratings into GW6..GW15!
    const clubInputs = teams.map((t) => {
      const r = clubRec.get(t.id);
      const last5 = r ? r.recent.slice(-5) : [];
      return {
        id: t.id,
        strength: 3,
        strengthAttackHome: 0,
        strengthAttackAway: 0,
        strengthDefHome: 0,
        strengthDefAway: 0,
        rawOverallHome: null,
        rawOverallAway: null,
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

      let mins = 0;
      let starts = 0;
      let goals = 0;
      let assists = 0;
      let xg = 0;
      let xa = 0;
      let defcon = 0;
      let bonus = 0;
      const fxMinMap = new Map<number, number>();
      for (const r of prevRows) {
        mins += r.minutes;
        const offStart = evidence.startsByMatch.get(
          `${p.id}/${r.fixtureId}/${r.minutes}`
        );
        if (offStart ?? r.minutes >= 60) starts += 1;
        goals += r.goals;
        assists += r.assists;
        xg += Number(r.expectedGoals ?? 0);
        xa += Number(r.expectedAssists ?? 0);
        defcon += r.defcon ?? 0;
        bonus += r.bonus;
        fxMinMap.set(r.fixtureId, r.minutes);
      }

      if (mins < 180) continue;

      const actualMins = targetRows.reduce((s, r) => s + r.minutes, 0);
      const actualPts = targetRows.reduce((s, r) => s + r.points, 0);

      const seasonMinFrac = p.minutes > 0 ? Math.min(1, mins / p.minutes) : 0;
      const saves = Math.round(p.saves * seasonMinFrac);
      const yc = Math.round(p.yellowCards * seasonMinFrac);
      const rc = Math.round(p.redCards * seasonMinFrac);

      const teamFin = (clubFinishedFx.get(p.teamId) ?? []).length;
      const last6Fx = (clubFinishedFx.get(p.teamId) ?? []).slice(-6);
      const recentClubMinutes = last6Fx.map((fid) => fxMinMap.get(fid) ?? 0);

      const last5Start = targetGw - 5;
      const spark: [
        number | null,
        number | null,
        number | null,
        number | null,
        number | null,
      ] = [null, null, null, null, null];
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
      const penOrder =
        typeof raw.penalties_order === "number" && raw.penalties_order > 0
          ? raw.penalties_order
          : null;
      const corOrder =
        typeof raw.corners_and_indirect_freekicks_order === "number" &&
        raw.corners_and_indirect_freekicks_order > 0
          ? raw.corners_and_indirect_freekicks_order
          : null;
      const fkOrder =
        typeof raw.direct_freekicks_order === "number" &&
        raw.direct_freekicks_order > 0
          ? raw.direct_freekicks_order
          : null;
      const costAtGw =
        targetRows[0]?.value && targetRows[0].value > 0
          ? targetRows[0].value
          : prevRows[prevRows.length - 1]?.value &&
              prevRows[prevRows.length - 1]!.value > 0
            ? prevRows[prevRows.length - 1]!.value
            : p.nowCost;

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
          lastKickoffMs: clubLastKo.get(p.teamId) ?? null,
          gwHistory: prevRows.map((r) => {
            const fxMeta = fixtureById.get(r.fixtureId);
            const side = evidence.historicalSides.get(`${p.id}/${r.fixtureId}`);
            const matchedHome =
              side !== undefined
                ? side
                : fxMeta && fxMeta.homeTeamId === p.teamId;
            const matchedAway =
              side !== undefined
                ? !side
                : fxMeta && fxMeta.awayTeamId === p.teamId;
            const offStart = evidence.startsByMatch.get(
              `${p.id}/${r.fixtureId}/${r.minutes}`
            );
            return {
              gameweekId: r.gameweekId,
              fixtureId: r.fixtureId,
              minutes: r.minutes,
              ...(offStart !== undefined ? { started: offStart } : {}),
              points: r.points,
              goals: r.goals,
              assists: r.assists,
              cleanSheet: r.cleanSheet,
              defcon: r.defcon ?? 0,
              ...(r.defcon === null ? { defconMissing: true } : {}),
              expectedGoals: Number(r.expectedGoals ?? 0),
              expectedAssists: Number(r.expectedAssists ?? 0),
              bps: r.bps,
              bonus: r.bonus,
              ...(fxMeta && matchedHome
                ? { opponentId: fxMeta.awayTeamId, isHome: true }
                : fxMeta && matchedAway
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

      const mf = bd.minutesForecast;
      const expectedMins = mf
        ? mf.reduce((s, leg) => s + leg[4], 0)
        : Math.min(90 * nextFx.length, bd.appearance * 44);
      const predictedSixty = mf
        ? 1 - mf.reduce((prod, leg) => prod * (1 - leg[1] / 100), 1)
        : Math.min(1, Math.max(0, bd.appearance / 2));
      const defThresh = p.positionId === 2 ? 10 : 12;
      const hasDefconData =
        p.positionId > 1 &&
        (targetRows.length === 0 || targetRows.every((r) => r.defcon !== null));
      const actualDefcon = hasDefconData
        ? targetRows.reduce(
            (s, r) => s + ((r.defcon ?? 0) >= defThresh ? 2 : 0),
            0
          )
        : null;

      if (nextFx.length === 1 && p.positionId <= 2) {
        const predCs = Math.min(1, Math.max(0, bd.cleanSheet / 4));
        const actCs = targetRows.some((r) => r.cleanSheet && r.minutes >= 60)
          ? 1
          : 0;
        csBrierSum += (predCs - actCs) ** 2;
        csCount += 1;
      }

      const row: EvalRow = {
        gw: targetGw,
        playerId: p.id,
        pos: p.positionId,
        cost: costAtGw,
        pred: bd.total,
        actual: actualPts,
        baseline: form,
        predHaul: bd.haulProb ?? 0,
        tails: bd.tails,
        actualHaul: actualPts >= 10 ? 1 : 0,
        actualMins,
        expectedMins,
        predictedSixty,
        actualSixty: actualMins >= 60 ? 1 : 0,
        predictedDefcon: p.positionId > 1 ? bd.defconOrSaves : 0,
        actualDefcon,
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
      capTop3Actual.push(
        (sortedAtt[0]!.actual + sortedAtt[1]!.actual + sortedAtt[2]!.actual) / 3
      );
    }
    if (sortedAll.length >= 10) {
      top10Actual.push(
        sortedAll.slice(0, 10).reduce((s, r) => s + r.actual, 0) / 10
      );
      const formTop10 = [...gwPreds]
        .sort((a, b) => b.baseline - a.baseline)
        .slice(0, 10);
      baselineTop10.push(
        formTop10.reduce((s, r) => s + r.actual, 0) / 10
      );
    }
  }

  const played1m = allEval.filter((r) => r.actualMins > 0);
  const starters60 = allEval.filter((r) => r.actualMins >= 60);
  const metricsFor = (rows: EvalRow[]) => {
    const n = rows.length;
    if (n === 0) return { N: 0 };
    const preds = rows.map((r) => r.pred);
    const acts = rows.map((r) => r.actual);
    const mae = rows.reduce((s, r) => s + Math.abs(r.pred - r.actual), 0) / n;
    const formMae =
      rows.reduce((s, r) => s + Math.abs(r.baseline - r.actual), 0) / n;
    const rmse = Math.sqrt(
      rows.reduce((s, r) => s + (r.pred - r.actual) ** 2, 0) / n
    );
    const meanPred = preds.reduce((s, v) => s + v, 0) / n;
    const meanAct = acts.reduce((s, v) => s + v, 0) / n;
    const bias = meanPred - meanAct;
    const haulPred = (rows.reduce((s, r) => s + r.predHaul, 0) / n) * 100;
    const haulAct = (rows.reduce((s, r) => s + r.actualHaul, 0) / n) * 100;
    const haulBrier =
      rows.reduce((s, r) => s + (r.predHaul - r.actualHaul) ** 2, 0) / n;
    const brier8 =
      rows.reduce(
        (s, r) => s + ((r.tails?.[0] ?? 0) - Number(r.actual >= 8)) ** 2,
        0
      ) / n;
    const brier15 =
      rows.reduce(
        (s, r) => s + ((r.tails?.[1] ?? 0) - Number(r.actual >= 15)) ** 2,
        0
      ) / n;
    const minsMae =
      rows.reduce((s, r) => s + Math.abs(r.actualMins - r.expectedMins), 0) / n;
    const sixtyBrier =
      rows.reduce((s, r) => s + (r.actualSixty - r.predictedSixty) ** 2, 0) / n;
    const defRows = rows.filter((r) => r.actualDefcon !== null);
    const defconMae =
      defRows.length > 0
        ? defRows.reduce(
            (s, r) => s + Math.abs(r.actualDefcon! - r.predictedDefcon),
            0
          ) / defRows.length
        : 0;
    return {
      N: n,
      ActMean: Number(meanAct.toFixed(2)),
      PredMean: Number(meanPred.toFixed(2)),
      Bias: Number(bias.toFixed(2)),
      MAE: Number(mae.toFixed(3)),
      FormMAE: Number(formMae.toFixed(3)),
      RMSE: Number(rmse.toFixed(3)),
      Pearson: Number(pearson(preds, acts).toFixed(4)),
      Spearman: Number(spearman(preds, acts).toFixed(4)),
      "ActHaul%": Number(haulAct.toFixed(1)),
      "PredHaul%": Number(haulPred.toFixed(1)),
      HaulBrier: Number(haulBrier.toFixed(4)),
      Brier8: Number(brier8.toFixed(4)),
      Brier15: Number(brier15.toFixed(4)),
      MinsMAE: Number(minsMae.toFixed(2)),
      SixtyBrier: Number(sixtyBrier.toFixed(4)),
      DefconMAE: Number(defconMae.toFixed(3)),
    };
  };

  console.log(
    `=== STRICT ZERO-LEAKAGE BACKTEST (GW6..GW15 | CleanSheetBrier=${(csBrierSum / Math.max(1, csCount)).toFixed(4)}) ===`
  );
  console.table([
    { Segment: "All eligible (incl. DNP)", ...metricsFor(allEval) },
    { Segment: "Did not play (0m)", ...metricsFor(allEval.filter((r) => r.actualMins === 0)) },
    { Segment: "Played >=1m", ...metricsFor(played1m) },
    { Segment: "Starters (>=60m)", ...metricsFor(starters60) },
  ]);

  console.log("\n=== BY POSITION (All eligible incl. DNP, GW6..GW15) ===");
  const posNames: Record<number, string> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };
  console.table(
    [1, 2, 3, 4].map((pos) => ({
      Pos: posNames[pos],
      ...metricsFor(allEval.filter((r) => r.pos === pos)),
    }))
  );

  console.log("\n=== BY PRICE TIER (All eligible incl. DNP, GW6..GW15) ===");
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
      ...metricsFor(allEval.filter((r) => r.cost >= t.min && r.cost <= t.max)),
    }))
  );

  const avg = (arr: number[]) =>
    arr.length > 0 ? (arr.reduce((s, v) => s + v, 0) / arr.length).toFixed(2) : "-";
  console.log("\n=== TOP PICKS HARVEST (GW6..GW15 AVG ACTUAL PTS/GW) ===");
  console.log({
    top1AttackerActualAvg: avg(capTop1Actual),
    top3AttackersActualAvg: avg(capTop3Actual),
    top10OverallActualAvg: avg(top10Actual),
    top10FormBaselineAvg: avg(baselineTop10),
  });

  // Live Open-GW Diagnostic Summary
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
      Mins: p.minutesByGw?.[gw]?.[0]?.[4] ?? "-",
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
      (p) =>
        `${p.webName}(${p.team.shortName},${p.position.shortName},xP=${getPlayerGwXpts(p, gw)},haul=${Math.round(getPlayerGwHaulProb(p, gw) * 100)}%)`
    )
  );
  console.log(
    "Extra:",
    capBoard.extraOptions.map(
      (p) =>
        `${p.webName}(${p.team.shortName},${p.position.shortName},xP=${getPlayerGwXpts(p, gw)},haul=${Math.round(getPlayerGwHaulProb(p, gw) * 100)}%)`
    )
  );

  const keyNames = [
    "Haaland", "Gabriel", "Calafiori", "Ødegaard", "Groß", "De Cuyper",
    "Muharemović", "Tavernier", "Evanilson", "Calvert-Lewin", "Palmer",
    "Rogers", "Rudoni", "N.Jackson", "Wirtz", "Isak", "B.Fernandes", "Barnes",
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
        [`GW${gw}`]: getPlayerGwXpts(p, gw),
        "#GW": gwRankMap.get(p.id),
        "5GW": getPlayerHorizonXpts(p, gw, 5),
        "#5G": h5RankMap.get(p.id),
        Haul: `${Math.round(getPlayerGwHaulProb(p, gw) * 100)}%`,
        Tier: p.tacticalProfile?.participationTier,
        Mins: p.minutesByGw?.[gw]?.[0]?.[4] ?? "-",
        State: p.tacticalProfile?.formState,
      }))
  );

  const draft = buildDefaultStarterDraft(ds.players, gw);
  const sampleNames = [
    "Verbruggen", "Trafford", "Gabriel", "Van Hecke", "Gvardiol", "Bogle", "Hill",
    "Palmer", "Rogers", "Mbeumo", "Tavernier", "Manzambi", "Haaland", "Evanilson", "Calvert-Lewin",
  ];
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
    console.log("Verdict:", doc.verdictKind);
    console.log(
      "Combo plans:",
      doc.comboPlans.map((c) => c.legs.map((l) => `${l.outPlayer.player.webName}->${l.inPlayer.webName}`).join(" + "))
    );
    console.log(
      "Single alts:",
      doc.singleAlternatives.map((l) => `${l.outPlayer.player.webName}->${l.inPlayer.webName}`)
    );
    console.log(
      "Smart transfers:",
      smart.map((s) => `${s.outPlayer.player.webName}->${s.inPlayer.webName}(${s.reasonKind})`)
    );
  }

  await prisma.$disconnect();
}

void main();
