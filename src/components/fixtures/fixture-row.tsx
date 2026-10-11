"use client";

import { ChevronDown } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import type { FixtureListItem } from "@/server/services/fixtures";

export type FixtureStatus = {
  state: "scheduled" | "live" | "finished";
  label: string | null;
  homeScore: number | null;
  awayScore: number | null;
};

/**
 * One fixture row — the FPL card idea in our palette: crests directly on the
 * card (no container), and a centre column whose pill always shows the
 * CURRENT state — kickoff time (upcoming), the score (live and finished) or
 * TBC (postponed) — with the status word (FT / LIVE) centred beneath it.
 * There is deliberately no match minute and no difficulty badge — FDR lives
 * on /fdr.
 */
export function FixtureRow({
  fixture,
  status,
  locale,
  expanded,
  onToggle,
}: {
  fixture: FixtureListItem;
  status: FixtureStatus;
  locale: Locale;
  expanded: boolean;
  onToggle: (fixtureId: number) => void;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.fixtures;
  const hasResult = status.state === "live" || status.state === "finished";

  return (
    <div className="flex items-center gap-3 px-3 py-3 md:px-4">
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-center gap-6 sm:gap-10">
          <span className="flex min-w-0 items-center gap-2">
            <TeamBadge
              code={fixture.home.code}
              shortName={fixture.home.shortName}
              className="size-6"
            />
            <span className="truncate text-sm font-medium text-navy">
              {fixture.home.shortName}
            </span>
          </span>

          <span className="flex shrink-0 flex-col items-center gap-1">
            {hasResult ? (
              <span className="flex items-center gap-1 rounded-md bg-muted px-2.5 py-1 font-heading text-base font-extrabold tabular-nums text-navy">
                <span dir="ltr">
                  {status.homeScore ?? dictionary.common.notAvailable}
                </span>
                <span
                  aria-hidden="true"
                  className="font-sans text-sm font-normal text-muted-foreground"
                >
                  –
                </span>
                <span dir="ltr">
                  {status.awayScore ?? dictionary.common.notAvailable}
                </span>
              </span>
            ) : fixture.kickoffTime ? (
              <LocalTime
                iso={fixture.kickoffTime}
                locale={locale}
                className="rounded-md bg-muted px-2.5 py-1 text-sm font-medium tabular-nums text-muted-foreground"
              />
            ) : (
              <span className="rounded-md bg-muted px-2.5 py-1 text-sm font-medium text-muted-foreground">
                {copy.tbc}
              </span>
            )}

            {status.state === "live" ? (
              <span className="flex items-center gap-1 text-xs font-semibold text-danger">
                <span className="relative flex size-1.5">
                  <span
                    aria-hidden="true"
                    className="absolute inline-flex size-full animate-live-pulse rounded-full bg-danger motion-reduce:hidden"
                  />
                  <span
                    aria-hidden="true"
                    className="relative inline-flex size-1.5 rounded-full bg-danger"
                  />
                </span>
                {status.label}
              </span>
            ) : status.state === "finished" ? (
              <span className="text-xs font-medium text-muted-foreground">
                {status.label}
              </span>
            ) : null}
          </span>

          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium text-navy">
              {fixture.away.shortName}
            </span>
            <TeamBadge
              code={fixture.away.code}
              shortName={fixture.away.shortName}
              className="size-6"
            />
          </span>
        </div>
      </div>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={copy.details}
        aria-expanded={expanded}
        onClick={() => onToggle(fixture.id)}
        className="shrink-0"
      >
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-4 transition-transform duration-200 motion-reduce:transition-none",
            expanded && "rotate-180"
          )}
        />
      </Button>
    </div>
  );
}
