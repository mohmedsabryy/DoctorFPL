import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { resolveAskEntities } from "@/lib/ask-entity-resolver";
import {
  classifyAdversarialInput,
  containsInternalLeak,
  getSafeRefusalReply,
} from "@/lib/ask-security";
import type { AskPlayerStub, AskUiBlock } from "@/lib/ask-types";
import { normalizeSearchToken, playerArabicFallback } from "@/lib/player-names";
import type { AskSessionContext } from "@/server/services/ask-tools";

export type AskGroundingAuditResult = {
  answerText: string;
  blocks: AskUiBlock[];
  blocksModified: boolean;
  followUps: string[];
  leakBlocked: boolean;
  warnings: string[];
};

const BUY_INTENT_RE =
  /(?:اشتري|أشتري|اجيب|أجيب|شراء|بديل|مكان|تبديل|يستحق\s+الشراء|buy|bring\s+in|get\s+|replace\s+with|transfer\s+in|worth\s+buying)/i;

const ILLEGAL_EXPLANATION_RE =
  /(?:3|٣|ثلاث|ثلاثة|الحد الأقصى|غير مسموح|لا يمكن|لا يمكنك|مخالف|ممنوع|موقوف|مصاب|غير متاح|تتجاوز|لا تكفي|club\s*cap|limit|3\s*per\s*club|illegal|blocked|cannot|can't|not\s+allowed|unavailable|over\s+budget|not\s+in\s+your\s+squad)/i;

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

function extractBlockPlayerIds(blocks: AskUiBlock[]): Set<number> {
  const ids = new Set<number>();
  for (const b of blocks) {
    switch (b.kind) {
      case "scout_list":
        for (const p of b.players) ids.add(p.playerId);
        break;
      case "captaincy_grid":
        for (const c of b.candidates) ids.add(c.playerId);
        break;
      case "player_compare":
        for (const p of b.players) ids.add(p.playerId);
        break;
      case "transfer_plan":
        for (const pl of b.plans) {
          for (const mv of pl.moves) {
            ids.add(mv.out.playerId);
            ids.add(mv.in.playerId);
          }
        }
        break;
      case "lineup_audit":
        ids.add(b.captain.playerId);
        ids.add(b.vice.playerId);
        for (const bp of b.benchOrder) ids.add(bp.playerId);
        break;
      case "price_outlook":
        for (const p of b.focusPlayers) ids.add(p.playerId);
        for (const p of b.risers) ids.add(p.playerId);
        for (const p of b.fallers) ids.add(p.playerId);
        break;
      case "live_impact":
        for (const t of b.threats) ids.add(t.playerId);
        for (const c of b.allTimeTopCaptains) ids.add(c.playerId);
        break;
      case "league_intel":
        for (const sp of b.setPieces) {
          for (const p of sp.penalties) ids.add(p.playerId);
          for (const p of sp.corners) ids.add(p.playerId);
          for (const p of sp.freekicks) ids.add(p.playerId);
        }
        break;
      default:
        break;
    }
  }
  return ids;
}

function isPlayerMentionedInAnswer(
  player: AskPlayerStub,
  normAnswer: string,
  rawAnswerLower: string
): boolean {
  const webLower = player.webName.toLowerCase();
  if (webLower.length >= 3 && rawAnswerLower.includes(webLower)) return true;

  const webNorm = normalizeSearchToken(player.webName);
  if (webNorm.length >= 3 && normAnswer.includes(webNorm)) return true;

  const parts = webNorm.split(/\s+/).filter((s) => s.length >= 4);
  const surname = parts.at(-1);
  if (surname && normAnswer.includes(surname)) return true;

  const arName = playerArabicFallback(player.webName, null);
  if (arName) {
    const arNorm = normalizeSearchToken(arName);
    if (arNorm.length >= 3 && normAnswer.includes(arNorm)) return true;
  }
  return false;
}

function buildFallbackFollowUps(params: {
  replyLocale: Locale;
  ctx: AskSessionContext;
  blocks: AskUiBlock[];
  fullClubShorts: Set<string>;
  existing: string[];
}): string[] {
  const fb = getDictionary(params.replyLocale).ask.fallbackFollowUps;
  const out = [...params.existing];
  const seen = new Set(out.map((s) => s.toLowerCase()));

  const pushUnique = (prompt: string) => {
    const clean = prompt.trim();
    if (!clean || clean.length < 10 || clean.length > 90) return;
    if (seen.has(clean.toLowerCase())) return;
    seen.add(clean.toLowerCase());
    out.push(clean);
  };

  const isSafeBuyCandidate = (p: AskPlayerStub): boolean => {
    if (p.status === "i" || p.status === "s" || p.status === "u" || p.chanceOfPlaying === 0) {
      return false;
    }
    if (
      !params.ctx.ownedPlayerIds.has(p.playerId) &&
      params.fullClubShorts.has(p.teamShort.toUpperCase())
    ) {
      return false;
    }
    return true;
  };

  for (const blk of params.blocks) {
    if (out.length >= 3) break;
    if (blk.kind === "scout_list" && blk.players.length >= 2) {
      const fit = blk.players.filter(isSafeBuyCandidate);
      const pair = fit.length >= 2 ? fit : blk.players;
      pushUnique(
        format(fb.compareTwo, {
          a: pair[0]!.webName,
          b: pair[1]!.webName,
        })
      );
      const buyable = fit.find((p) => !params.ctx.ownedPlayerIds.has(p.playerId));
      if (buyable) {
        pushUnique(
          format(fb.playerDossier, {
            player: buyable.webName,
            price: `£${(buyable.priceTenths / 10).toFixed(1)}m`,
          })
        );
      }
    } else if (blk.kind === "captaincy_grid" && blk.candidates.length >= 2) {
      pushUnique(
        format(fb.compareTwo, {
          a: blk.candidates[0]!.webName,
          b: blk.candidates[1]!.webName,
        })
      );
    } else if (blk.kind === "player_compare" && blk.players.length >= 1) {
      pushUnique(
        format(fb.clubFixtures, {
          club: blk.players[0]!.teamShort,
        })
      );
    } else if (blk.kind === "league_intel") {
      const club =
        blk.focusClubShort ??
        blk.clubs[0]?.teamShort ??
        blk.setPieces[0]?.teamShort;
      if (club) {
        pushUnique(format(fb.clubFixtures, { club }));
      }
    }
  }

  if (out.length < 2) {
    pushUnique(format(fb.captainCheck, { gw: params.ctx.openGwId }));
  }
  if (out.length < 3) {
    pushUnique(fb.budgetScout);
  }

  return out.slice(0, 3);
}

/**
 * Deterministic post-synthesis grounding verifier, card-coherence guard & follow-up sanitizer.
 *
 * Enforces five hard invariants before any response reaches the user or DB:
 * 1) Output Canary Guard: if ANY internal prompt/context/key marker leaked into
 *    the reply, replace the entire reply with a safe refusal and wipe blocks/follow-ups.
 * 2) Card–Text Coherence Guard: if a `scout_list` card shares 0% player overlap with
 *    the generated tactical verdict (e.g. a mismatched tool call), prune the broken card
 *    so the UI NEVER displays contradictory players above the text!
 * 3) Strict Follow-Up Hygiene + Contextual Fallback: reject bare player names (`Haaland`,
 *    `Groß`, `De Cuyper`), wrong-locale chips, ungrounded prompt-echo players, departed
 *    stars, and 3/3 club-capped or injured buy pitches — regenerating grounded follow-ups
 *    from verified blocks whenever the model output falls short.
 * 4) Price & Club Hallucination Detection: verify explicit prices (`£X.Xm` / `X.X مليون`)
 *    and club tags next to unique active players against live 2026/27 `PlannerDataset`.
 * 5) Illegal Move Consistency: verify blocked transfer cards are explained in prose.
 */
export function auditAndSanitizeAskResponse(params: {
  answerText: string;
  followUps: string[];
  replyLocale: Locale;
  ctx: AskSessionContext;
  emittedBlocks: AskUiBlock[];
  hadIllegalMoveToolResult: boolean;
  userMessage?: string;
}): AskGroundingAuditResult {
  const warnings: string[] = [];

  // 1) Hard Output Canary Check
  if (containsInternalLeak(params.answerText)) {
    warnings.push("output_internal_leak_blocked");
    return {
      answerText: getSafeRefusalReply(params.replyLocale, "leak"),
      blocks: [],
      blocksModified: params.emittedBlocks.length > 0,
      followUps: [],
      leakBlocked: true,
      warnings,
    };
  }

  // 2) Card–Text Coherence Guard (prune contradictory `scout_list` blocks with 0% overlap)
  const normAnswer = normalizeSearchToken(params.answerText);
  const rawAnswerLower = params.answerText.toLowerCase();
  const cleanBlocks: AskUiBlock[] = [];
  let blocksModified = false;

  for (const blk of params.emittedBlocks) {
    if (
      blk.kind === "scout_list" &&
      blk.players.length > 0 &&
      params.answerText.trim().length >= 40
    ) {
      const hasAnyOverlap = blk.players.some((p) =>
        isPlayerMentionedInAnswer(p, normAnswer, rawAnswerLower)
      );
      if (!hasAnyOverlap) {
        warnings.push(`scout_card_text_mismatch_pruned:${blk.sortBy}`);
        blocksModified = true;
        continue;
      }
    }
    cleanBlocks.push(blk);
  }

  // Build 3/3 full-club set for linked squad
  const fullClubShorts = new Set<string>();
  if (params.ctx.openGwState) {
    const counts = new Map<string, number>();
    for (const s of params.ctx.openGwState.squad) {
      const code = s.player.team.shortName.toUpperCase();
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    for (const [code, cnt] of counts.entries()) {
      if (cnt >= 3) fullClubShorts.add(code);
    }
  }

  // Build allowed grounded player set for this turn (blocks + answer + user message + owned squad)
  const allowedTurnPlayerIds = new Set<number>([
    ...extractBlockPlayerIds(cleanBlocks),
    ...params.ctx.ownedPlayerIds,
  ]);
  if (params.userMessage) {
    const userEnt = resolveAskEntities({
      message: params.userMessage,
      dataset: params.ctx.dataset,
      ownedPlayerIds: params.ctx.ownedPlayerIds,
    });
    for (const p of userEnt.players) allowedTurnPlayerIds.add(p.playerId);
  }
  const ansEnt = resolveAskEntities({
    message: params.answerText,
    dataset: params.ctx.dataset,
    ownedPlayerIds: params.ctx.ownedPlayerIds,
  });
  for (const p of ansEnt.players) allowedTurnPlayerIds.add(p.playerId);

  // 3) Strict Deterministic Follow-Up Chip Sanitizer
  const cleanFollowUps: string[] = [];
  for (const rawChip of params.followUps) {
    const chip = rawChip.trim();
    if (chip.length < 10 || chip.length > 90) {
      warnings.push("followup_length_stripped");
      continue;
    }
    const wordCount = chip.split(/\s+/).filter(Boolean).length;
    if (wordCount < 3) {
      warnings.push("followup_bare_fragment_stripped");
      continue;
    }
    if (params.replyLocale === "ar" && !ARABIC_CHAR_RE.test(chip)) {
      warnings.push("followup_locale_mismatch_stripped");
      continue;
    }
    if (containsInternalLeak(chip)) {
      warnings.push("followup_leak_stripped");
      continue;
    }
    const sec = classifyAdversarialInput({
      message: chip,
      hasResolvedFootballEntity: true,
    });
    if (sec.blocked) {
      warnings.push("followup_adversarial_stripped");
      continue;
    }

    const ent = resolveAskEntities({
      message: chip,
      dataset: params.ctx.dataset,
      ownedPlayerIds: params.ctx.ownedPlayerIds,
    });

    // Never suggest departed stars (Salah, Son, KDB...) in clickable follow-ups
    if (ent.nonPlStarsMentioned.length > 0) {
      warnings.push(`followup_departed_star_stripped:${ent.nonPlStarsMentioned[0]}`);
      continue;
    }

    // Reject prompt-echo ghost players that were never part of this turn or the user's squad
    if (allowedTurnPlayerIds.size > 0 && ent.players.length > 0) {
      const hasGhostPlayer = ent.players.some(
        (m) => m.confidence === "exact" && !allowedTurnPlayerIds.has(m.playerId)
      );
      if (hasGhostPlayer) {
        warnings.push("followup_ungrounded_player_stripped");
        continue;
      }
    }

    // If follow-up proposes buying a player, ensure it doesn't pitch a 3/3 club-capped
    // unowned player or a 0%-injured/unavailable player as a target
    if (BUY_INTENT_RE.test(chip) && ent.players.length > 0) {
      const hasBadTarget = ent.players.some((m) => {
        if (m.isOwned) return false;
        const raw = params.ctx.playerById.get(m.playerId);
        if (!raw) return false;
        if (
          raw.status === "i" ||
          raw.status === "s" ||
          raw.status === "u" ||
          raw.chanceOfPlaying === 0
        ) {
          return true;
        }
        if (fullClubShorts.has(m.teamShort.toUpperCase())) {
          const sellsSameClub = ent.players.some(
            (other) =>
              other.isOwned &&
              other.teamShort.toUpperCase() === m.teamShort.toUpperCase()
          );
          if (!sellsSameClub) return true;
        }
        return false;
      });
      if (hasBadTarget) {
        warnings.push("followup_illegal_or_injured_target_stripped");
        continue;
      }
    }

    cleanFollowUps.push(chip);
    if (cleanFollowUps.length >= 3) break;
  }

  const finalFollowUps =
    cleanFollowUps.length >= 2 || cleanBlocks.length === 0
      ? cleanFollowUps
      : buildFallbackFollowUps({
          replyLocale: params.replyLocale,
          ctx: params.ctx,
          blocks: cleanBlocks,
          fullClubShorts,
          existing: cleanFollowUps,
        });

  // 4) Grounding Consistency Checks (logged for Admin Monitor & regression alerts)
  if (
    params.hadIllegalMoveToolResult &&
    !ILLEGAL_EXPLANATION_RE.test(params.answerText)
  ) {
    warnings.push("illegal_move_explanation_missing");
  }

  // Check for blatant wrong-club tags on unique active players (e.g. "Isak (NEW)" when Isak is LIV)
  const validTeamCodes = new Set(
    params.ctx.dataset.teams.map((t) => t.shortName.toUpperCase())
  );
  const playerTagRe = /\b([A-Z][A-Za-z.'-]{2,18})\s*\(([A-Z]{3})\)/g;
  for (const match of params.answerText.matchAll(playerTagRe)) {
    const pName = match[1]!;
    const taggedClub = match[2]!.toUpperCase();
    if (!validTeamCodes.has(taggedClub)) continue;
    const matches = params.ctx.dataset.players.filter(
      (p) => p.webName.toLowerCase() === pName.toLowerCase()
    );
    if (matches.length !== 1) continue;
    const actual = matches[0]!;
    const actualClub = actual.team.shortName.toUpperCase();
    if (actualClub === taggedClub) continue;

    const oppCodes = new Set(
      (params.ctx.dataset.teamFixtures[actual.team.id]?.[params.ctx.openGwId] ?? [])
        .map((fx) => fx.opponentShort.toUpperCase())
    );
    if (!oppCodes.has(taggedClub)) {
      warnings.push(`wrong_club_tag:${actual.webName}:${taggedClub}!=${actualClub}`);
    }
  }

  // Check for blatant price hallucinations in the same clause as a unique active player (e.g. "Haaland ... £11.0m" when £15.8m)
  const playerPriceRe =
    /\b([A-Z][A-Za-z.'-]{2,18})\b(?:(?![A-Z][a-z]{2,})[^\n.!?،؛]){0,75}?(?:£\s*(\d{1,2}\.\d)m?|\b(\d{1,2}\.\d)\s*مليون)/g;
  for (const match of params.answerText.matchAll(playerPriceRe)) {
    const pName = match[1]!;
    const fullSpan = match[0] ?? "";
    // Skip explicit range descriptions ("between 7.0 and 12.0") or budget-remaining phrasing ("بنك" / "bank")
    if (
      /(?:(?:^|\s)(?:بين|تتراوح|بنك|البنك|متبقي|المتبقي|تحت|أقل من|فوق)(?:\s|$)|\b(?:between|bank|remaining|under|over)\b)/i.test(
        fullSpan
      )
    ) {
      continue;
    }
    const statedRaw = match[2] ?? match[3];
    if (!statedRaw) continue;
    const statedPrice = Number(statedRaw);
    if (!Number.isFinite(statedPrice) || statedPrice < 3.5 || statedPrice > 18) {
      continue;
    }
    const matches = params.ctx.dataset.players.filter(
      (p) => p.webName.toLowerCase() === pName.toLowerCase()
    );
    if (matches.length !== 1) continue;
    const actual = matches[0]!;
    const actualPrice = actual.nowCost / 10;
    // Allow small buffer for selling price if owned, flag blatant mismatches >= £0.5m
    const maxAllowedDiff = params.ctx.ownedPlayerIds.has(actual.id) ? 0.9 : 0.4;
    if (Math.abs(statedPrice - actualPrice) >= maxAllowedDiff) {
      warnings.push(
        `wrong_price:${actual.webName}:${statedPrice.toFixed(1)}!=${actualPrice.toFixed(1)}`
      );
    }
  }

  // Verify transfer_plan card with illegalReasons wasn't paired with an affirmative contradiction
  const hasBlockedCard = cleanBlocks.some(
    (b) =>
      b.kind === "transfer_plan" &&
      Array.isArray(b.illegalReasons) &&
      b.illegalReasons.length > 0
  );
  if (hasBlockedCard && !ILLEGAL_EXPLANATION_RE.test(params.answerText)) {
    warnings.push("blocked_card_text_mismatch");
  }

  return {
    answerText: params.answerText,
    blocks: cleanBlocks,
    blocksModified,
    followUps: finalFollowUps,
    leakBlocked: false,
    warnings,
  };
}
