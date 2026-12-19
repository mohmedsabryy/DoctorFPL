import { format, getDictionary } from "@/i18n/dictionaries";
import type { AskStarterPrompt } from "@/lib/ask-types";
import { selectLiveWhatIfSpotlightPlayer } from "@/server/services/ask-squad-signals";
import type { AskSessionContext } from "@/server/services/ask-tools";
import { loadPriceChangesBoard } from "@/server/services/price-changes";

/**
 * Generates 4 context-aware, 1-tap starter prompts tailored to the active
 * Gameweek phase (`pre_deadline` vs `live`) AND the user's real 15-man squad
 * (surfacing urgent injury replacements or tonight's price drops automatically).
 */
export async function buildDynamicAskStarters(
  ctx: AskSessionContext
): Promise<AskStarterPrompt[]> {
  const s = getDictionary(ctx.locale).ask.starters;
  const gw = ctx.gwPhase === "live" ? ctx.currentGwId : ctx.openGwId;

  // ── Case 1: Live Gameweek + Linked/Guest Squad ─────────────────────────
  if (ctx.gwPhase === "live" && ctx.openGwState) {
    const spotlight = selectLiveWhatIfSpotlightPlayer(ctx);
    const capPlayer = spotlight?.player ?? null;

    const starters: AskStarterPrompt[] = [
      {
        id: "live-summary",
        category: "live",
        label: s.liveSummaryLabel,
        prompt: format(s.liveSummaryPrompt, { gw }),
      },
      {
        id: "live-threats",
        category: "live",
        label: s.liveThreatsLabel,
        prompt: format(s.liveThreatsPrompt, { gw }),
      },
    ];

    if (capPlayer) {
      starters.push({
        id: "live-whatif",
        category: "live",
        label: format(s.liveWhatIfLabel, { player: capPlayer.webName }),
        prompt: format(s.liveWhatIfPrompt, {
          player: capPlayer.webName,
          gw,
        }),
      });
    } else {
      starters.push({
        id: "live-captain-next",
        category: "captaincy",
        label: format(s.captainSquadLabel, { gw: ctx.openGwId }),
        prompt: format(s.captainSquadPrompt, { gw: ctx.openGwId }),
      });
    }

    starters.push({
      id: "all-time-caps",
      category: "intel",
      label: s.allTimeCapsLabel,
      prompt: format(s.allTimeCapsPrompt, { gw }),
    });

    return starters;
  }

  // ── Case 2: Pre-Deadline + Linked/Guest Squad ──────────────────────────
  if (ctx.openGwState) {
    const starters: AskStarterPrompt[] = [];

    // Slot 1: Smart Squad Urgency (Flagged starter -> Falling price -> Full Audit)
    const flaggedStarter = ctx.openGwState.starters.find(
      (n) =>
        n.player.status === "i" ||
        n.player.status === "s" ||
        n.player.status === "u" ||
        (n.player.chanceOfPlaying !== null && n.player.chanceOfPlaying <= 50)
    );

    if (flaggedStarter) {
      starters.push({
        id: "urgent-replace",
        category: "transfer",
        label: format(s.replaceFlaggedLabel, {
          player: flaggedStarter.player.webName,
        }),
        prompt: format(s.replaceFlaggedPrompt, {
          player: flaggedStarter.player.webName,
          gw: ctx.openGwId,
        }),
      });
    } else {
      const priceBoard = await loadPriceChangesBoard().catch(() => null);
      const fallingOwned = priceBoard
        ? priceBoard.board.players.find(
            (p) =>
              ctx.ownedPlayerIds.has(p.id) && p.tonightLikelihood <= -3
          )
        : null;

      if (fallingOwned) {
        starters.push({
          id: "urgent-price-drop",
          category: "transfer",
          label: format(s.priceDropLabel, { player: fallingOwned.webName }),
          prompt: format(s.priceDropPrompt, { player: fallingOwned.webName }),
        });
      } else {
        starters.push({
          id: "audit-xi",
          category: "audit",
          label: format(s.auditSquadLabel, { gw: ctx.openGwId }),
          prompt: format(s.auditSquadPrompt, { gw: ctx.openGwId }),
        });
      }
    }

    starters.push(
      {
        id: "captain-squad",
        category: "captaincy",
        label: format(s.captainSquadLabel, { gw: ctx.openGwId }),
        prompt: format(s.captainSquadPrompt, { gw: ctx.openGwId }),
      },
      {
        id: "best-transfer",
        category: "transfer",
        label: s.bestTransferLabel,
        prompt: format(s.bestTransferPrompt, { gw: ctx.openGwId }),
      },
      {
        id: "chip-plan",
        category: "chips",
        label: s.chipsLabel,
        prompt: s.chipsPrompt,
      }
    );

    return starters;
  }

  // ── Case 3: Unlinked Guest / General FPL Mode ──────────────────────────
  return [
    {
      id: "guest-captain",
      category: "captaincy",
      label: format(s.guestCaptainLabel, { gw: ctx.openGwId }),
      prompt: format(s.guestCaptainPrompt, { gw: ctx.openGwId }),
    },
    {
      id: "guest-diffs",
      category: "transfer",
      label: s.guestDiffsLabel,
      prompt: s.guestDiffsPrompt,
    },
    {
      id: "guest-prices",
      category: "transfer",
      label: s.guestPricesLabel,
      prompt: s.guestPricesPrompt,
    },
    {
      id: "guest-intel",
      category: "intel",
      label: s.guestIntelLabel,
      prompt: format(s.guestIntelPrompt, { gw: ctx.openGwId }),
    },
  ];
}
