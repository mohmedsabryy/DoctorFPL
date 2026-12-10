"use client";

import { useState } from "react";
import type { FplManagerSummary } from "@/lib/fpl-api";
import type { FavouriteClubInfo, FplManagerHistory } from "@/lib/profile";
import { FplIdField, type TeamStatePayload } from "./fpl-id-field";

/**
 * Compact FPL Manager Identity Card wrapper on `/profile` — keeps the
 * essential linked team passport (Team Name, Manager, Country, Favourite Club,
 * Overall Rank, Total Points, Latest GW Points, Squad Value, Change ID & Unlink)
 * while full season charts & chips live in `/live`.
 */
export function FplManagerHub({
  initialValue,
  initialSummary,
  initialClub,
  initialHistory,
}: {
  initialValue: number | null;
  initialSummary: FplManagerSummary | null;
  initialClub: FavouriteClubInfo | null;
  initialHistory: FplManagerHistory | null;
}) {
  const [history, setHistory] = useState<FplManagerHistory | null>(
    initialHistory
  );

  function handleTeamStateChange(next: TeamStatePayload) {
    setHistory(next.history);
  }

  return (
    <FplIdField
      initialValue={initialValue}
      initialSummary={initialSummary}
      initialClub={initialClub}
      history={history}
      onTeamStateChange={handleTeamStateChange}
    />
  );
}
