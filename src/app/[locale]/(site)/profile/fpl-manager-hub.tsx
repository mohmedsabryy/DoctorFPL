"use client";

import { useState } from "react";
import type { Locale } from "@/i18n/config";
import type { FplManagerSummary } from "@/lib/fpl-api";
import type { FavouriteClubInfo, FplManagerHistory } from "@/lib/profile";
import { FplIdField, type TeamStatePayload } from "./fpl-id-field";
import { SeasonJourneyCard } from "./season-journey-card";

/**
 * Coordinates shared live state between the Official FPL Manager Passport (chip
 * clicks, refresh, link/unlink) and the interactive Season Journey analytics.
 */
export function FplManagerHub({
  locale,
  initialValue,
  initialSummary,
  initialClub,
  initialHistory,
  gwAverages,
}: {
  locale: Locale;
  initialValue: number | null;
  initialSummary: FplManagerSummary | null;
  initialClub: FavouriteClubInfo | null;
  initialHistory: FplManagerHistory | null;
  gwAverages: Record<number, number>;
}) {
  const [linked, setLinked] = useState(initialValue !== null);
  const [history, setHistory] = useState<FplManagerHistory | null>(
    initialHistory
  );
  const [focusedGw, setFocusedGw] = useState<number | null>(() => {
    const list = initialHistory?.current ?? [];
    return list.length > 0 ? list[list.length - 1]!.event : null;
  });

  function handleTeamStateChange(next: TeamStatePayload) {
    setLinked(next.id !== null);
    setHistory(next.history);
    const list = next.history?.current ?? [];
    setFocusedGw(list.length > 0 ? list[list.length - 1]!.event : null);
  }

  return (
    <div className="contents lg:col-span-7 lg:flex lg:flex-col lg:gap-6">
      <div className="order-1 lg:order-none">
        <FplIdField
          initialValue={initialValue}
          initialSummary={initialSummary}
          initialClub={initialClub}
          history={history}
          focusedGw={focusedGw}
          onSelectGw={setFocusedGw}
          onTeamStateChange={handleTeamStateChange}
        />
      </div>

      <div className="order-3 lg:order-none">
        <SeasonJourneyCard
          locale={locale}
          linked={linked}
          history={history}
          gwAverages={gwAverages}
          focusedGw={focusedGw}
          onSelectGw={setFocusedGw}
        />
      </div>
    </div>
  );
}
