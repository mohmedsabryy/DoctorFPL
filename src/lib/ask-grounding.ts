import type { Locale } from "@/i18n/config";
import { resolveAskEntities } from "@/lib/ask-entity-resolver";
import {
  classifyAdversarialInput,
  containsInternalLeak,
  getSafeRefusalReply,
} from "@/lib/ask-security";
import type { AskUiBlock } from "@/lib/ask-types";
import type { AskSessionContext } from "@/server/services/ask-tools";

export type AskGroundingAuditResult = {
  answerText: string;
  followUps: string[];
  leakBlocked: boolean;
  warnings: string[];
};

const BUY_INTENT_RE =
  /(?:اشتري|أشتري|اجيب|أجيب|شراء|بديل|مكان|تبديل|buy|bring\s+in|get\s+|replace\s+with|transfer\s+in)/i;

const ILLEGAL_EXPLANATION_RE =
  /(?:3|٣|ثلاث|ثلاثة|الحد الأقصى|غير مسموح|لا يمكن|لا يمكنك|مخالف|ممنوع|موقوف|مصاب|غير متاح|تتجاوز|لا تكفي|club\s*cap|limit|3\s*per\s*club|illegal|blocked|cannot|can't|not\s+allowed|unavailable|over\s+budget|not\s+in\s+your\s+squad)/i;

/**
 * Deterministic post-synthesis grounding verifier & follow-up sanitizer.
 *
 * Enforces three hard invariants before any response reaches the user or DB:
 * 1) Output Canary Guard: if ANY internal prompt/context/key marker leaked into
 *    the reply, replace the entire reply with a safe refusal and wipe follow-ups.
 * 2) Follow-Up Hygiene: drop any suggested follow-up chip that contains internal
 *    leaks, adversarial text, departed non-PL stars (e.g. Salah), or recommends
 *    buying an unavailable player or a 3/3 club-capped player.
 * 3) Grounding Telemetry: detect and flag high-signal factual contradictions
 *    (e.g. outdated club codes next to live 2026/27 players, or failing to note
 *    an illegal transfer block) without mangling valid tactical prose.
 */
export function auditAndSanitizeAskResponse(params: {
  answerText: string;
  followUps: string[];
  replyLocale: Locale;
  ctx: AskSessionContext;
  emittedBlocks: AskUiBlock[];
  hadIllegalMoveToolResult: boolean;
}): AskGroundingAuditResult {
  const warnings: string[] = [];

  // 1) Hard Output Canary Check
  if (containsInternalLeak(params.answerText)) {
    warnings.push("output_internal_leak_blocked");
    return {
      answerText: getSafeRefusalReply(params.replyLocale, "leak"),
      followUps: [],
      leakBlocked: true,
      warnings,
    };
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

  // 2) Deterministic Follow-Up Chip Sanitizer
  const cleanFollowUps: string[] = [];
  for (const rawChip of params.followUps) {
    const chip = rawChip.trim();
    if (chip.length < 4 || chip.length > 90) continue;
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
        // Only reject 3/3 club cap if chip doesn't also name a same-club owned player to sell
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

  // 3) Grounding Consistency Checks (logged for Admin Monitor & regression alerts)
  if (
    params.hadIllegalMoveToolResult &&
    !ILLEGAL_EXPLANATION_RE.test(params.answerText)
  ) {
    warnings.push("illegal_move_explanation_missing");
  }

  // Check for blatant wrong-club tags on unique active players (e.g. "Isak (NEW)" when Isak is LIV
  // and NEW is NOT Isak's GW opponent!)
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

    // Make sure `(TAGGED)` isn't actually their opponent in the open GW
    const oppCodes = new Set(
      (params.ctx.dataset.teamFixtures[actual.team.id]?.[params.ctx.openGwId] ?? [])
        .map((fx) => fx.opponentShort.toUpperCase())
    );
    if (!oppCodes.has(taggedClub)) {
      warnings.push(`wrong_club_tag:${actual.webName}:${taggedClub}!=${actualClub}`);
    }
  }

  // Verify transfer_plan card with illegalReasons wasn't paired with an affirmative contradiction
  const hasBlockedCard = params.emittedBlocks.some(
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
    followUps: cleanFollowUps,
    leakBlocked: false,
    warnings,
  };
}
