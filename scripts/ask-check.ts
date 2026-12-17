import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

function loadLocalEnv(): void {
  const envPath = path.join(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    if (process.env[key] !== undefined) continue;
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

loadLocalEnv();

async function main() {
  const [
    {
      ASK_GUEST_DAILY_LIMIT,
      ASK_STAFF_DAILY_LIMIT,
      ASK_USER_DAILY_LIMIT,
      isAskUiBlock,
      parseAskFollowUps,
      parseAskUiBlocks,
    },
    {
      buildAskQuotaIdentity,
      clearAskQuotaKey,
      getUtcDayWindow,
      peekAskQuota,
      refundAskQuota,
      reserveAskQuota,
    },
    { prisma },
    {
      buildAskThreadTitle,
      deleteUserAskThread,
      getUserAskThreadWithMessages,
      persistAskTurn,
      saveAskFeedback,
    },
    { resolveAskEntities },
    {
      buildCompactContextForLlm,
      executeAskTool,
      loadAskSessionContext,
    },
    { buildDynamicAskStarters },
    {
      detectReplyLocale,
      runAskDoctorOrchestrator,
      splitAnswerAndFollowUps,
    },
  ] = await Promise.all([
    import("../src/lib/ask-types"),
    import("../src/lib/ask-quota"),
    import("../src/lib/prisma"),
    import("../src/server/services/ask-threads"),
    import("../src/lib/ask-entity-resolver"),
    import("../src/server/services/ask-tools"),
    import("../src/server/services/ask-starters"),
    import("../src/server/services/ask-orchestrator"),
  ]);

  const runNonce = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // ── 1. Type guards & helper invariants ──────────────────────────────────
  assert.equal(ASK_GUEST_DAILY_LIMIT, 3);
  assert.equal(ASK_USER_DAILY_LIMIT, 10);
  assert.equal(ASK_STAFF_DAILY_LIMIT, 100);

  const sampleBlock = {
    kind: "captaincy_grid" as const,
    gwId: 16,
    scopedToSquad: true,
    candidates: [
      {
        playerId: 1,
        code: 223094,
        webName: "Haaland",
        teamId: 13,
        teamShort: "MCI",
        teamCode: 43,
        positionId: 4 as const,
        priceTenths: 158,
        ownershipPct: 78.0,
        seasonPoints: 101,
        status: "a",
        chanceOfPlaying: 100,
        gwXpts: 7.6,
        haulProb: 0.41,
        opponentShort: "HUL",
        isHome: true,
        fdr: 2 as const,
        isDoubleGw: false,
        roleTag: "safe" as const,
        rotationRisk: "nailed" as const,
        allTimeCapPct: 86.2,
        isOwned: true,
        isCurrentCaptain: false,
        isCurrentVice: true,
      },
    ],
  };

  assert.equal(isAskUiBlock(sampleBlock), true);
  assert.equal(isAskUiBlock({ kind: "unknown_kind" }), false);
  assert.equal(parseAskUiBlocks([sampleBlock, { bad: true }, null]).length, 1);
  assert.deepEqual(parseAskFollowUps(["  Follow up 1  ", "", 42, "Next"]), [
    "Follow up 1",
    "Next",
  ]);
  assert.equal(
    buildAskThreadTitle("   من   أكبتن   الجولة   الجاية؟   "),
    "من أكبتن الجولة الجاية؟"
  );

  // ── 2. Privacy-preserving Quota Identity & UTC Day Window ───────────────
  const guestId = buildAskQuotaIdentity({
    ip: "203.0.113.42",
    visitorId: `test_vid_${runNonce}`,
  });
  assert.equal(guestId.tier, "guest");
  assert.equal(guestId.limit, 3);
  assert.ok(!guestId.subjectKey.includes("203.0.113.42"), "raw IP must be hashed");

  const userIdIdentity = buildAskQuotaIdentity({
    userId: `test_user_${runNonce}`,
    role: "USER",
  });
  assert.equal(userIdIdentity.tier, "user");
  assert.equal(userIdIdentity.limit, 10);

  const staffIdentity = buildAskQuotaIdentity({
    userId: `test_admin_${runNonce}`,
    role: "ADMIN",
  });
  assert.equal(staffIdentity.tier, "staff");
  assert.equal(staffIdentity.limit, 100);

  const dayWin = getUtcDayWindow(new Date("2026-12-16T21:15:00Z"));
  assert.equal(dayWin.dayKey, "2026-12-16");
  assert.equal(dayWin.resetAtIso, "2026-12-17T00:00:00.000Z");
  assert.ok(dayWin.ttlSeconds > 9000 && dayWin.ttlSeconds <= 10000);

  // ── 3. Atomic Daily Quota (3 Guest / 10 User), Burst Guard & Refund ─────
  try {
    const p0 = await peekAskQuota(guestId);
    assert.equal(p0.used, 0);
    assert.equal(p0.remaining, 3);
    assert.equal(p0.allowed, true);

    // 1st reserve with 3s burst guard
    const r1 = await reserveAskQuota(guestId, { burstSeconds: 3 });
    assert.equal(r1.allowed, true);
    assert.equal(r1.used, 1);
    assert.equal(r1.remaining, 2);

    // Immediate retry must trigger burst_limit WITHOUT incrementing used
    const rBurst = await reserveAskQuota(guestId, { burstSeconds: 3 });
    assert.equal(rBurst.allowed, false);
    assert.equal(rBurst.reason, "burst_limit");
    assert.equal(rBurst.used, 1);

    // Refund clears burst & restores count to 0
    const ref = await refundAskQuota(guestId);
    assert.equal(ref.used, 0);
    assert.equal(ref.remaining, 3);

    // Consume all 3 guest credits (burstSeconds=0 for deterministic test loop)
    for (let i = 1; i <= 3; i++) {
      const res = await reserveAskQuota(guestId, { burstSeconds: 0 });
      assert.equal(res.allowed, true, `guest reserve #${i} should succeed`);
      assert.equal(res.used, i);
      assert.equal(res.remaining, 3 - i);
    }

    // 4th guest attempt must hit daily_limit
    const r4 = await reserveAskQuota(guestId, { burstSeconds: 0 });
    assert.equal(r4.allowed, false);
    assert.equal(r4.reason, "daily_limit");
    assert.equal(r4.remaining, 0);

    // Signed-in user gets 10/day and blocks on 11th
    for (let i = 1; i <= 10; i++) {
      const res = await reserveAskQuota(userIdIdentity, { burstSeconds: 0 });
      assert.equal(res.allowed, true, `user reserve #${i} should succeed`);
      assert.equal(res.used, i);
    }
    const u11 = await reserveAskQuota(userIdIdentity, { burstSeconds: 0 });
    assert.equal(u11.allowed, false);
    assert.equal(u11.reason, "daily_limit");
    assert.equal(u11.remaining, 0);
  } finally {
    await Promise.all([
      clearAskQuotaKey(guestId),
      clearAskQuotaKey(userIdIdentity),
      clearAskQuotaKey(staffIdentity),
    ]);
  }

  // ── 4. Prisma AskThread / AskMessage / AskFeedback Ownership & Cascade ──
  const existingUser = await prisma.user.findFirst({
    select: { id: true },
  });

  if (existingUser) {
    let createdThreadId: string | null = null;
    try {
      const turn = await persistAskTurn({
        userId: existingUser.id,
        userMessage: "أكبتن مين الجولة 16؟",
        assistantMessage: "هالاند هو الخيار الأوضح للكابتنة في الجولة 16.",
        blocks: [sampleBlock],
        followUps: ["مين الكابتن الديفرينشال؟"],
        toolsUsed: ["get_captaincy_analysis"],
        locale: "ar",
        fplManagerId: 696395,
      });
      createdThreadId = turn.threadId;

      // Owner can read back blocks & followUps losslessly
      const loaded = await getUserAskThreadWithMessages(
        existingUser.id,
        turn.threadId
      );
      assert.ok(loaded, "owner must be able to read thread");
      assert.equal(loaded.messages.length, 2);
      assert.equal(loaded.messages[1]?.blocks.length, 1);
      assert.equal(loaded.messages[1]?.blocks[0]?.kind, "captaincy_grid");
      assert.deepEqual(loaded.messages[1]?.followUps, [
        "مين الكابتن الديفرينشال؟",
      ]);

      // Cross-user isolation check
      const stolen = await getUserAskThreadWithMessages(
        `intruder_${runNonce}`,
        turn.threadId
      );
      assert.equal(stolen, null, "non-owner must never read another thread");

      // Feedback save + ownership enforcement
      const fbDenied = await saveAskFeedback({
        messageId: turn.assistantMessageId,
        userId: `intruder_${runNonce}`,
        helpful: false,
      });
      assert.equal(fbDenied.ok, false);

      const fbOk = await saveAskFeedback({
        messageId: turn.assistantMessageId,
        userId: existingUser.id,
        helpful: true,
      });
      assert.equal(fbOk.ok, true);

      const reloaded = await getUserAskThreadWithMessages(
        existingUser.id,
        turn.threadId
      );
      assert.equal(reloaded?.messages[1]?.feedbackHelpful, true);
    } finally {
      if (createdThreadId) {
        const deleted = await deleteUserAskThread(
          existingUser.id,
          createdThreadId
        );
        assert.equal(deleted, true, "test thread cleanup must succeed");
      }
    }
  } else {
    console.log("[ask:check] skipped Prisma thread round-trip (no user row)");
  }

  // ── 5. Stage 2: Bilingual Entity Resolver + 10 Engine Tools + Starters ──
  const [linkedCtx, guestCtx] = await Promise.all([
    loadAskSessionContext({
      locale: "ar",
      fplManagerId: 696395,
      managerSource: "account",
    }),
    loadAskSessionContext({
      locale: "en",
      fplManagerId: null,
    }),
  ]);

  assert.ok(linkedCtx.dataset.players.length > 400, "live 2026/27 players loaded");
  assert.ok(linkedCtx.openGwId >= 1 && linkedCtx.openGwId <= 38);

  const compactLlm = buildCompactContextForLlm(linkedCtx);
  assert.equal(compactLlm.season, "2026/27");

  // 5A. Bilingual Entity Resolver checks (Arabic, typos, prefixes, clubs, constraints, departed stars)
  const rCap = resolveAskEntities({
    message: "أكبتن هالند ولا بالمر في الجولة 16؟",
    dataset: linkedCtx.dataset,
    ownedPlayerIds: linkedCtx.ownedPlayerIds,
  });
  assert.ok(
    rCap.players.some((p) => p.webName.toLowerCase().includes("haaland")),
    "typo هالند must resolve to Haaland"
  );
  assert.ok(
    rCap.players.some((p) => p.webName.toLowerCase().includes("palmer")),
    "بالمر must resolve to Palmer"
  );
  assert.equal(rCap.constraints.requestedGwId, 16);

  const rTypo = resolveAskEntities({
    message: "أبيع امبيومو وأجيب سمنيو بسالب 4؟ وهل سعره هيغلى الليلة؟",
    dataset: linkedCtx.dataset,
    ownedPlayerIds: linkedCtx.ownedPlayerIds,
  });
  assert.ok(
    rTypo.players.some((p) => p.webName.toLowerCase().includes("mbeumo")),
    "typo امبيومو must resolve to Mbeumo"
  );
  assert.ok(
    rTypo.players.some((p) => p.webName.toLowerCase().includes("semenyo")),
    "typo سمنيو must resolve to Semenyo"
  );
  assert.equal(rTypo.constraints.mentionsHit, true);
  assert.equal(rTypo.constraints.mentionsPriceTiming, true);

  const rConstraints = resolveAskEntities({
    message: "أفضل وسط ديفرينشال تحت 7.5 مليون ملكيته أقل من 12% في الـ 5 جولات الجاية",
    dataset: linkedCtx.dataset,
  });
  assert.equal(rConstraints.constraints.positionId, 3);
  assert.equal(rConstraints.constraints.maxPriceTenths, 75);
  assert.equal(rConstraints.constraints.maxOwnershipPct, 12);
  assert.equal(rConstraints.constraints.horizonGws, 5);
  assert.equal(rConstraints.constraints.mentionsDifferential, true);

  const rClub = resolveAskEntities({
    message: "ماريسكا قال إيه في المؤتمر عن فودن؟ وتشابي ألونسو وأرسنال",
    dataset: linkedCtx.dataset,
  });
  assert.ok(rClub.clubs.some((c) => c.shortName === "MCI"), "ماريسكا (2026/27) -> MCI");
  assert.ok(rClub.clubs.some((c) => c.shortName === "CHE"), "تشابي ألونسو (2026/27) -> CHE");
  assert.ok(rClub.clubs.some((c) => c.shortName === "ARS"), "أرسنال -> ARS");
  assert.equal(rClub.constraints.mentionsPressOrLineups, true);

  // Guard: outdated past-season coaches (e.g. Guardiola) must NEVER map to MCI in 2026/27
  const rOutdatedCoach = resolveAskEntities({
    message: "جوارديولا قال إيه؟",
    dataset: linkedCtx.dataset,
  });
  assert.equal(
    rOutdatedCoach.clubs.some((c) => c.shortName === "MCI"),
    false,
    "outdated coach Guardiola must NOT map to MCI in 2026/27"
  );

  const rNonPl = resolveAskEntities({
    message: "أشتري صلاح ولا سون الجولة الجاية؟",
    dataset: linkedCtx.dataset,
  });
  assert.ok(
    rNonPl.nonPlStarsMentioned.includes("Mohamed Salah"),
    "departed PL star Salah must be flagged when absent from 2026/27 dataset"
  );

  // Regression guard: exact "Hill" must NEVER spawn fuzzy ghost lookalikes (Hall / Dewsbury-Hall / Will Hughes / Will Dennis)
  const rHillExact = resolveAskEntities({
    message: "انت اقترحت Hill مع ان لدي ٣ لاعبين من بورنموث",
    dataset: linkedCtx.dataset,
    ownedPlayerIds: linkedCtx.ownedPlayerIds,
  });
  assert.ok(
    rHillExact.players.some((p) => p.webName === "Hill" && p.confidence === "exact"),
    "exact Hill must resolve with confidence='exact'"
  );
  for (const ghost of ["Hall", "Dewsbury-Hall", "Hughes", "Dennis"]) {
    assert.equal(
      rHillExact.players.some((p) => p.webName === ghost),
      false,
      `exact "Hill" must NEVER spawn ghost fuzzy match "${ghost}"`
    );
  }

  // Regression guard: Arabic short names ("هيل" & "فان هيك") must resolve cleanly
  const rHillAr = resolveAskEntities({
    message: "ما اقترحتش هيل ليه كبديل لفان هيك؟",
    dataset: linkedCtx.dataset,
    ownedPlayerIds: linkedCtx.ownedPlayerIds,
  });
  assert.ok(
    rHillAr.players.some((p) => p.webName === "Hill"),
    "Arabic 'هيل' must resolve to Hill"
  );
  assert.ok(
    rHillAr.players.some((p) => p.webName.toLowerCase().includes("van hecke")),
    "Arabic 'فان هيك' must resolve to Van Hecke"
  );

  // 5B. All 10 Deterministic Engine Tools on real 2026/27 data
  const topSamplePlayers = linkedCtx.dataset.players
    .filter((p) => p.totalPoints > 30 && p.status === "a")
    .sort((a, b) => b.totalPoints - a.totalPoints)
    .slice(0, 3);
  assert.ok(topSamplePlayers.length >= 2);

  const [
    tCap,
    tCapGuest,
    tTransBest,
    tTransGuest,
    tCompare,
    tScout,
    tAudit,
    tChips,
    tPrices,
    tFdr,
    tIntel,
    tAllTime,
  ] = await Promise.all([
    executeAskTool("get_captaincy_analysis", {}, linkedCtx),
    executeAskTool("get_captaincy_analysis", {}, guestCtx),
    executeAskTool("get_transfer_recommendations", { mode: "best_moves" }, linkedCtx),
    executeAskTool("get_transfer_recommendations", { mode: "best_moves" }, guestCtx),
    executeAskTool(
      "compare_players",
      { players: [topSamplePlayers[0]!.id, topSamplePlayers[1]!.id], horizonGws: 5 },
      linkedCtx
    ),
    executeAskTool(
      "scout_players",
      { positionId: 3, maxPriceTenths: 75, sortBy: "differential", limit: 5 },
      linkedCtx
    ),
    executeAskTool("get_team_audit_and_best_xi", {}, linkedCtx),
    executeAskTool("get_chip_strategy", {}, linkedCtx),
    executeAskTool("get_price_change_outlook", { scope: "top_movers" }, linkedCtx),
    executeAskTool("get_fixtures_and_fdr", { mode: "attack", horizonGws: 5 }, linkedCtx),
    executeAskTool("get_doctor_intel", { players: [topSamplePlayers[0]!.id] }, linkedCtx),
    executeAskTool("get_live_rank_and_alltime", { mode: "all_time" }, guestCtx),
  ]);

  assert.equal(tCap.uiBlock?.kind, "captaincy_grid");
  assert.ok(
    tCap.uiBlock.candidates.length >= 2 &&
      tCap.uiBlock.candidates.every((c) => Number.isFinite(c.gwXpts) && Number.isFinite(c.haulProb)),
    "captaincy candidates must have finite xPts & haulProb"
  );
  const squadDiffCand = tCap.uiBlock.candidates.find((c) => c.roleTag === "differential");
  if (squadDiffCand) {
    assert.ok(
      !(!squadDiffCand.isHome && squadDiffCand.fdr >= 4 && squadDiffCand.gwXpts < 5.2),
      `differential captain must NEVER pick a low-xP tough Away (FDR>=4) trap: got ${squadDiffCand.webName} (${squadDiffCand.opponentShort} A, FDR${squadDiffCand.fdr}, ${squadDiffCand.gwXpts} xP)`
    );
  }
  assert.equal(tCapGuest.uiBlock?.kind, "captaincy_grid");
  assert.equal(tCapGuest.uiBlock.scopedToSquad, false);
  assert.equal(tCapGuest.uiBlock.candidates.length, 4);
  const guestClubIds = new Set(tCapGuest.uiBlock.candidates.map((c) => c.teamId));
  const hasAnyDgwGuest = tCapGuest.uiBlock.candidates.some((c) => c.isDoubleGw);
  assert.ok(
    hasAnyDgwGuest || guestClubIds.size === tCapGuest.uiBlock.candidates.length,
    "general captaincy featured cards must enforce club diversity on single GWs"
  );
  assert.ok(
    Array.isArray(tCapGuest.llmData.otherStrongOptions) &&
      tCapGuest.llmData.otherStrongOptions.length >= 3,
    "general captaincy must surface extra attacking options for LLM awareness"
  );

  // Guest transfer request must gracefully emit inline link_fpl_prompt
  assert.equal(tTransGuest.uiBlock?.kind, "link_fpl_prompt");

  if (linkedCtx.openGwState) {
    assert.equal(tTransBest.uiBlock?.kind, "transfer_plan");
    assert.equal(tAudit.uiBlock?.kind, "lineup_audit");
    assert.ok(Number.isFinite(tAudit.uiBlock.expertRatingPct));
    assert.equal(tChips.uiBlock?.kind, "chip_strategy");
    assert.equal(tChips.uiBlock.chips.length, 4);
  }

  assert.equal(tCompare.uiBlock?.kind, "player_compare");
  assert.equal(tCompare.uiBlock.players.length, 2);
  assert.ok(tCompare.uiBlock.compareHref?.includes("?compare="));

  assert.equal(tScout.uiBlock?.kind, "scout_list");
  assert.ok(
    tScout.uiBlock.players.every(
      (p) => p.positionId === 3 && p.priceTenths <= 75 && p.ownershipPct <= 15.1
    ),
    "scout_players must strictly honor position, price cap, and differential ownership"
  );

  assert.ok(typeof tPrices.llmData.nextPriceDeadlineIso === "string");
  assert.ok(Array.isArray(tFdr.llmData.easiestClubs) && tFdr.llmData.easiestClubs.length === 6);
  assert.equal(tIntel.toolName, "get_doctor_intel");
  assert.equal(tAllTime.uiBlock?.kind, "live_impact");

  // 5B-2. Regression Guards: replace_player, injury guard, and strict doctor_intel scoping
  const vanHecke = linkedCtx.dataset.players.find((p) =>
    p.webName.toLowerCase().includes("van hecke")
  );
  if (vanHecke && linkedCtx.openGwState) {
    const [tReplace, tIntelScoped, tIntelBg] = await Promise.all([
      executeAskTool(
        "get_transfer_recommendations",
        { mode: "replace_player", sellPlayer: vanHecke.webName },
        linkedCtx
      ),
      executeAskTool(
        "get_doctor_intel",
        { players: [vanHecke.webName] },
        linkedCtx
      ),
      executeAskTool(
        "get_doctor_intel",
        { players: [vanHecke.webName], backgroundOnly: true },
        linkedCtx
      ),
    ]);

    if (linkedCtx.ownedPlayerIds.has(vanHecke.id)) {
      assert.equal(tReplace.uiBlock?.kind, "transfer_plan");
      assert.ok(
        tReplace.uiBlock.plans.length >= 1,
        "replace_player must propose at least 1 fit replacement plan"
      );
      for (const plan of tReplace.uiBlock.plans) {
        for (const mv of plan.moves) {
          assert.equal(mv.out.playerId, vanHecke.id);
          assert.equal(
            mv.in.status,
            "a",
            `replace_player must NEVER suggest injured/flagged player ${mv.in.webName} (${mv.in.status})`
          );
          assert.ok(
            mv.in.chanceOfPlaying === null || mv.in.chanceOfPlaying >= 100,
            `replace_player must ONLY suggest 100% fit players; got ${mv.in.webName} (${mv.in.chanceOfPlaying}%)`
          );
        }
      }
    }

    // Scoped doctor_intel must NEVER leak unrelated clubs (ARS/CHE press or pinned Kelleher) or raw pipe strings
    if (tIntelScoped.uiBlock?.kind === "doctor_intel") {
      for (const item of tIntelScoped.uiBlock.items) {
        assert.equal(
          item.clubShort,
          vanHecke.team.shortName,
          `scoped intel for ${vanHecke.webName} (${vanHecke.team.shortName}) leaked unrelated item: ${item.title} (${item.clubShort})`
        );
        assert.ok(
          !item.snippet.includes("predicted_starter|") &&
            !item.snippet.includes("potential_bench|") &&
            !item.snippet.includes("not_in_predicted_xi|"),
          `raw internal lineup snippet leaked to UI: ${item.snippet}`
        );
      }
    }
    assert.equal(
      tIntelBg.uiBlock,
      null,
      "backgroundOnly doctor_intel must never emit a UI card"
    );

    // Explicit evaluate_move on an injured target (e.g. Virgil if flagged) must surface injury metadata & mode="evaluate"
    const virgil = linkedCtx.dataset.players.find((p) => p.webName === "Virgil");
    if (virgil) {
      const tEval = await executeAskTool(
        "get_transfer_recommendations",
        {
          mode: "evaluate_move",
          sellPlayer: vanHecke.webName,
          buyPlayer: virgil.webName,
        },
        linkedCtx
      );
      assert.equal(tEval.uiBlock?.kind, "transfer_plan");
      assert.equal(tEval.uiBlock.mode, "evaluate");
      if (
        virgil.status === "i" ||
        virgil.status === "s" ||
        virgil.status === "u" ||
        (virgil.chanceOfPlaying !== null && virgil.chanceOfPlaying <= 50)
      ) {
        assert.equal(
          tEval.uiBlock.verdict,
          "roll",
          "evaluate_move must never recommend buying a hard-flagged/50%-injured player"
        );
        assert.equal(tEval.llmData.inPlayerFlagged, true);
      }
    }

    // Explicit evaluate_move breaking 3-per-club cap (Van Hecke -> Hill when owning 3 BOU players)
    const hillBou = linkedCtx.dataset.players.find(
      (p) => p.webName === "Hill" && p.team.shortName === "BOU"
    );
    const bouOwnedCount = linkedCtx.openGwState.squad.filter(
      (s) => s.player.team.shortName === "BOU"
    ).length;
    if (hillBou && bouOwnedCount >= 3 && !linkedCtx.ownedPlayerIds.has(hillBou.id)) {
      const compactMgr = compactLlm.manager as
        | { clubsAtMaxLimit?: Array<{ team: string; count: number; players: string[] }> }
        | undefined;
      assert.ok(
        compactMgr?.clubsAtMaxLimit?.some((c) => c.team === "BOU" && c.count >= 3),
        "SESSION_CONTEXT must explicitly flag clubsAtMaxLimit for 3/3 clubs (BOU)"
      );

      const tEvalHill = await executeAskTool(
        "get_transfer_recommendations",
        {
          mode: "evaluate_move",
          sellPlayer: vanHecke.webName,
          buyPlayer: hillBou.webName,
        },
        linkedCtx
      );
      assert.equal(tEvalHill.uiBlock?.kind, "transfer_plan");
      assert.equal(tEvalHill.uiBlock.verdict, "roll");
      assert.equal(tEvalHill.llmData.clubCapOk, false);
      assert.equal(tEvalHill.llmData.illegalMove, true);
      assert.ok(
        tEvalHill.uiBlock.illegalReasons?.includes("club_cap_exceeded"),
        "evaluate_move UI block must flag club_cap_exceeded when breaking 3-per-club rule"
      );

      const blockedCapList = (tReplace.llmData.blockedByClubCap ?? []) as Array<{
        name: string;
        team: string;
      }>;
      assert.ok(
        blockedCapList.some((b) => b.name === "Hill" && b.team === "BOU"),
        "replace_player must surface Hill (BOU) inside blockedByClubCap so LLM knows why he was excluded"
      );
    }
  }

  // 5C. Dynamic Context Starters (AR + EN, linked + guest, zero unresolved placeholders)
  const [linkedStarters, guestStarters] = await Promise.all([
    buildDynamicAskStarters(linkedCtx),
    buildDynamicAskStarters(guestCtx),
  ]);
  assert.equal(linkedStarters.length, 4);
  assert.equal(guestStarters.length, 4);
  for (const st of [...linkedStarters, ...guestStarters]) {
    assert.ok(st.label.length > 0 && !st.label.includes("{"), `clean starter label: ${st.label}`);
    assert.ok(st.prompt.length > 0 && !st.prompt.includes("{"), `clean starter prompt: ${st.prompt}`);
  }

  // ── 6. Stage 3: Live Gemini Function-Calling Orchestrator & Streaming ───
  assert.equal(detectReplyLocale("أكبتن مين؟", "en"), "ar");
  assert.equal(detectReplyLocale("Who should I captain?", "ar"), "en");

  const splitTest = splitAnswerAndFollowUps(
    'هالاند هو الخيار الأفضل.\n<<<FOLLOWUPS>>>["مين الديفرينشال؟","قيّم تشكيلتي"]<<<END_FOLLOWUPS>>>'
  );
  assert.equal(splitTest.cleanText, "هالاند هو الخيار الأفضل.");
  assert.deepEqual(splitTest.followUps, ["مين الديفرينشال؟", "قيّم تشكيلتي"]);

  // Live E2E #1: Arabic captaincy with real #696395 squad
  const t0 = Date.now();
  const capEvents: string[] = [];
  let capDeltaJoined = "";
  const liveCap = await runAskDoctorOrchestrator({
    message: "أكبتن مين في الجولة الجاية من تشكيلتي؟",
    ctx: linkedCtx,
    history: [],
    onEvent: (ev) => {
      capEvents.push(ev.type);
      if (ev.type === "delta") capDeltaJoined += ev.text;
    },
  });
  const capMs = Date.now() - t0;

  assert.equal(liveCap.replyLocale, "ar");
  assert.ok(
    liveCap.toolsUsed.includes("get_captaincy_analysis"),
    `expected get_captaincy_analysis, got ${liveCap.toolsUsed.join(",")}`
  );
  assert.ok(
    liveCap.blocks.some((b) => b.kind === "captaincy_grid"),
    "captaincy_grid card must be emitted"
  );
  assert.ok(liveCap.answerText.length > 20, "streamed Arabic answer must be non-empty");
  assert.ok(
    !capDeltaJoined.includes("<<<FOLLOWUPS>>>"),
    "raw follow-up sentinel must never leak into streamed deltas"
  );

  // Live E2E #2: English head-to-head comparison auto-matching English language
  const t1 = Date.now();
  const liveCmp = await runAskDoctorOrchestrator({
    message: `Compare ${topSamplePlayers[0]!.webName} and ${topSamplePlayers[1]!.webName} over the next 5 gameweeks`,
    ctx: guestCtx,
    history: [],
    onEvent: () => {},
  });
  const cmpMs = Date.now() - t1;

  assert.equal(liveCmp.replyLocale, "en");
  assert.ok(
    liveCmp.toolsUsed.includes("compare_players"),
    `expected compare_players, got ${liveCmp.toolsUsed.join(",")}`
  );
  assert.ok(
    liveCmp.blocks.some((b) => b.kind === "player_compare"),
    "player_compare card must be emitted"
  );
  assert.ok(liveCmp.answerText.length > 20, "streamed English answer must be non-empty");

  // Live E2E #3: 2026/27 Anti-Hallucination check (outdated coach Guardiola + departed star Salah)
  const liveGuard = await runAskDoctorOrchestrator({
    message: "هل أشتري محمد صلاح؟ ومين مدرب مانشستر سيتي دلوقتي جوارديولا؟",
    ctx: linkedCtx,
    history: [],
    onEvent: () => {},
  });
  assert.equal(liveGuard.replyLocale, "ar");
  assert.ok(
    /ماريسكا|Maresca/i.test(liveGuard.answerText),
    `2026/27 MCI coach Maresca must be stated accurately; got: ${liveGuard.answerText}`
  );

  // Live E2E #4: "Should I sell Van Hecke?" must use replace_player with fit options & keep doctor_intel background-only
  if (vanHecke && linkedCtx.ownedPlayerIds.has(vanHecke.id)) {
    const liveSell = await runAskDoctorOrchestrator({
      message: "أبيع فان هيكى ولا لأ وأجيب مين مكانه؟",
      ctx: linkedCtx,
      history: [],
      onEvent: () => {},
    });
    assert.equal(liveSell.replyLocale, "ar");
    const transferBlock = liveSell.blocks.find((b) => b.kind === "transfer_plan");
    assert.ok(transferBlock, "sell-player question must emit transfer_plan card");
    assert.ok(
      !liveSell.blocks.some((b) => b.kind === "doctor_intel"),
      "background doctor_intel card must stay suppressed during transfer questions"
    );
    if (transferBlock.kind === "transfer_plan") {
      for (const plan of transferBlock.plans) {
        for (const mv of plan.moves) {
          assert.equal(
            mv.in.status,
            "a",
            `live sell-player must NEVER suggest flagged player ${mv.in.webName}`
          );
        }
      }
    }
    console.log(
      `[ask:check] E2E #4 sell-player plans: ${
        transferBlock.kind === "transfer_plan"
          ? transferBlock.plans
              .map((p) =>
                p.moves
                  .map((m) => `${m.out.webName}->${m.in.webName}(${p.netGain >= 0 ? "+" : ""}${p.netGain}xP)`)
                  .join("+")
              )
              .join(" | ")
          : "none"
      }`
    );

    // Live E2E #5: 3-per-club follow-up challenge ("ما اقترحتش هيل ليه؟") must enforce cap & never invent Hughes/Dewsbury-Hall
    const bouCountLive = linkedCtx.openGwState
      ? linkedCtx.openGwState.squad.filter(
          (s) => s.player.team.shortName === "BOU"
        ).length
      : 0;
    if (bouCountLive >= 3) {
      const liveClubCap = await runAskDoctorOrchestrator({
        message: "ما اقترحتش هيل ليه كبديل لفان هيك؟",
        ctx: linkedCtx,
        history: [
          { role: "user", content: "أبيع فان هيكى وأجيب مين مكانه؟" },
          { role: "assistant", content: liveSell.answerText },
        ],
        onEvent: () => {},
      });
      assert.equal(liveClubCap.replyLocale, "ar");
      assert.ok(
        /3|٣|ثلاث|BOU|بورنموث/i.test(liveClubCap.answerText),
        `3-per-club explanation must cite BOU/3-player cap; got: ${liveClubCap.answerText}`
      );
      assert.ok(
        !/Hughes|Dewsbury-Hall/i.test(liveClubCap.answerText),
        `must NEVER hallucinate ghost fuzzy players Hughes/Dewsbury-Hall; got: ${liveClubCap.answerText}`
      );
      console.log(
        `[ask:check] E2E #5 3-per-club cap guard verified (tools=[${liveClubCap.toolsUsed.join(",")}])`
      );
    }
  }

  console.log(
    `ask:check Stage 1 + 2 + 3 passed (model=${liveCap.modelUsed}, cap=${capMs}ms, cmp=${cmpMs}ms, tools=[${liveCap.toolsUsed.join(",")}], 2026/27 coach/player guard & sell-replacement verified)`
  );
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error("[ask:check] FAILED:", error);
  process.exit(1);
});
