"use client";

import { useMemo, useState } from "react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Check, ChevronDown, Clock, Users, X } from "lucide-react";
import { Container } from "@/components/container";
import { ClubLineupCard } from "@/components/lineups/club-lineup-card";
import { useActiveLocale } from "@/components/locale-provider";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import type { PublicLineupsHubData } from "@/lib/lineups-types";
import { getClubManagerVisual } from "@/lib/sections-managers";
import { cn } from "@/lib/utils";

/**
 * Public Club-by-Club Predicted Lineups Hub (`/lineups`):
 * - Clean single-line GW hero (`التشكيلات المتوقعة للجولة {gw}` / `GW {gw} Predicted Lineups`)
 * - Custom Radix Popover Club Dropdown (`All Clubs` + all 20 Premier League clubs)
 * - Vertical stack of standalone Club Predicted Lineup Cards (Club + Manager
 *   header, tactical pitch with enlarged portraits/names, and Starting XI +
 *   Potential Starters start-probability tables).
 */
export function LineupsHub({
  locale: propLocale,
  data,
  initialClubShort = null,
  isAdmin = false,
}: {
  locale: Locale;
  data: PublicLineupsHubData;
  initialClubShort?: string | null;
  isAdmin?: boolean;
}) {
  const locale = useActiveLocale(propLocale);
  const dict = getDictionary(locale);
  const copy = dict.lineups;

  const initialClubId = useMemo(() => {
    if (!initialClubShort) return null;
    const norm = initialClubShort.trim().toUpperCase();
    const match = data.clubs.find((c) => c.shortName.toUpperCase() === norm);
    return match?.id ?? null;
  }, [data.clubs, initialClubShort]);

  const [selectedClubId, setSelectedClubId] = useState<number | null>(
    initialClubId
  );
  const [clubMenuOpen, setClubMenuOpen] = useState(false);

  const publishedClubIds = useMemo(
    () => new Set(data.clubLineups.map((item) => item.team.id)),
    [data.clubLineups]
  );

  const handleSelectClub = (clubId: number | null) => {
    setSelectedClubId(clubId);
    setClubMenuOpen(false);

    const url = new URL(window.location.href);
    url.searchParams.delete("gw");
    if (clubId !== null) {
      const club = data.clubs.find((c) => c.id === clubId);
      if (club) url.searchParams.set("club", club.shortName);
    } else {
      url.searchParams.delete("club");
    }
    window.history.replaceState(null, "", url);
  };

  const selectedClub = useMemo(
    () =>
      selectedClubId !== null
        ? (data.clubs.find((c) => c.id === selectedClubId) ?? null)
        : null,
    [data.clubs, selectedClubId]
  );

  const selectedClubLabel = selectedClub
    ? clubDisplayName(
        {
          name: selectedClub.nameEn,
          shortName: selectedClub.shortName,
          nameAr: selectedClub.nameAr,
        },
        locale,
        dict
      )
    : null;

  const visibleClubLineups = useMemo(() => {
    if (selectedClubId === null) return data.clubLineups;
    return data.clubLineups.filter((item) => item.team.id === selectedClubId);
  }, [data.clubLineups, selectedClubId]);

  const selectedPendingClub =
    selectedClub && visibleClubLineups.length === 0 ? selectedClub : null;

  const selectedPendingVisual = selectedPendingClub
    ? getClubManagerVisual(selectedPendingClub.shortName)
    : null;

  return (
    <div className="space-y-3.5 pb-12 sm:space-y-4">
      {/* Compact Broadcast Hero Bar with Integrated Club Filter Dropdown */}
      <section className="bg-hero-arena border-b border-white/10 py-3.5 text-white sm:py-4">
        <Container className="flex items-center justify-between gap-2.5 sm:gap-4">
          <h1 className="min-w-0 font-heading text-base font-extrabold leading-snug text-white sm:text-2xl md:text-3xl">
            {format(copy.titleWithGw, { gw: data.gameweekId })}
          </h1>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <PopoverPrimitive.Root
              open={clubMenuOpen}
              onOpenChange={setClubMenuOpen}
            >
              <PopoverPrimitive.Trigger asChild>
                <button
                  type="button"
                  aria-label={copy.clubFilterAria}
                  className={cn(
                    "inline-flex h-9 max-w-44 cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 text-xs font-extrabold transition-colors focus-visible:ring-2 focus-visible:ring-pitch/60 focus-visible:outline-none sm:h-10 sm:min-w-44 sm:max-w-56 sm:px-3.5 sm:text-sm",
                    selectedClub
                      ? "border-pitch/60 bg-pitch/15 text-white hover:border-pitch hover:bg-pitch/20"
                      : "border-white/20 bg-white/10 text-white hover:border-white/35 hover:bg-white/15"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                    {selectedClub ? (
                      <>
                        <TeamBadge
                          code={selectedClub.code}
                          shortName={selectedClub.shortName}
                          className="size-4.5 shrink-0 object-contain sm:size-5"
                        />
                        <span className="truncate">{selectedClubLabel}</span>
                      </>
                    ) : (
                      <span className="truncate">{copy.allClubs}</span>
                    )}
                  </span>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      "size-4 shrink-0 transition-transform duration-150",
                      selectedClub ? "text-pitch" : "text-white/75",
                      clubMenuOpen && "rotate-180"
                    )}
                  />
                </button>
              </PopoverPrimitive.Trigger>

              <PopoverPrimitive.Portal>
                <PopoverPrimitive.Content
                  dir={dirFor(locale)}
                  align="end"
                  sideOffset={8}
                  collisionPadding={12}
                  className="z-50 w-76 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl sm:w-96"
                >
                  <button
                    type="button"
                    onClick={() => handleSelectClub(null)}
                    className={cn(
                      "mb-1.5 flex w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-xs font-extrabold transition-colors",
                      selectedClubId === null
                        ? "bg-navy text-white"
                        : "bg-slate-50 text-navy hover:bg-slate-100"
                    )}
                  >
                    <span>{copy.allClubs}</span>
                    {selectedClubId === null ? (
                      <Check
                        aria-hidden="true"
                        className="size-3.5 text-pitch"
                      />
                    ) : null}
                  </button>

                  <div className="grid max-h-80 grid-cols-1 gap-1 overflow-y-auto p-0.5 sm:grid-cols-2">
                    {data.clubs.map((club) => {
                      const active = selectedClubId === club.id;
                      const ready = publishedClubIds.has(club.id);
                      const label = clubDisplayName(
                        {
                          name: club.nameEn,
                          shortName: club.shortName,
                          nameAr: club.nameAr,
                        },
                        locale,
                        dict
                      );
                      return (
                        <button
                          key={club.id}
                          type="button"
                          onClick={() => handleSelectClub(club.id)}
                          className={cn(
                            "flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-bold transition-colors",
                            active
                              ? "bg-navy text-white"
                              : ready
                                ? "text-navy hover:bg-slate-100"
                                : "text-slate-400 hover:bg-slate-50 hover:text-slate-600"
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <TeamBadge
                              code={club.code}
                              shortName={club.shortName}
                              className={cn(
                                "size-5 shrink-0 object-contain",
                                !ready && !active && "opacity-55"
                              )}
                            />
                            <span className="truncate">{label}</span>
                          </span>

                          {active ? (
                            <Check
                              aria-hidden="true"
                              className="size-3.5 shrink-0 text-pitch"
                            />
                          ) : ready ? (
                            <span
                              aria-hidden="true"
                              className="size-1.5 shrink-0 rounded-full bg-pitch-strong"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </PopoverPrimitive.Content>
              </PopoverPrimitive.Portal>
            </PopoverPrimitive.Root>

            {selectedClub ? (
              <button
                type="button"
                aria-label={copy.clearClubFilter}
                title={copy.clearClubFilter}
                onClick={() => handleSelectClub(null)}
                className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white/85 transition-colors hover:border-white/35 hover:bg-white/20 hover:text-white focus-visible:ring-2 focus-visible:ring-pitch/60 focus-visible:outline-none sm:size-10"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            ) : null}
          </div>
        </Container>
      </section>

      <Container className="space-y-5">
        {/* Club-by-Club Stacked Predicted Lineups */}
        {visibleClubLineups.length > 0 ? (
          <div className="space-y-6">
            {visibleClubLineups.map((item) => (
              <ClubLineupCard
                key={item.team.id}
                item={item}
                locale={locale}
                gameweekId={data.gameweekId}
                isAdmin={isAdmin}
                defaultExpandedMobile={selectedClubId !== null}
              />
            ))}
          </div>
        ) : selectedPendingClub && selectedPendingVisual ? (
          <div className="lineup-match-card overflow-hidden rounded-2xl">
            <div
              className={cn(
                "relative flex items-center gap-3 overflow-hidden px-4 py-3.5 text-white",
                selectedPendingVisual.gradientClass
              )}
            >
              <div aria-hidden="true" className="press-card-banner-scrim" />
              <div className="press-card-crest-halo relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full p-1.5">
                <TeamBadge
                  code={selectedPendingClub.code}
                  shortName={selectedPendingClub.shortName}
                  className="size-7 object-contain"
                />
              </div>
              <h2 className="relative z-10 font-heading text-base font-extrabold text-white">
                {selectedClubLabel}
              </h2>
            </div>

            <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
              <span className="inline-flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <Clock aria-hidden="true" className="size-5" />
              </span>
              <div className="space-y-1">
                <p className="font-heading text-base font-extrabold text-navy">
                  {copy.pendingLineupTitle}
                </p>
                <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-500 sm:text-sm">
                  {format(copy.pendingLineupBody, {
                    club: selectedClubLabel ?? "",
                  })}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleSelectClub(null)}
                className="mt-1 h-9 rounded-xl border-slate-300 bg-white px-4 text-xs font-extrabold text-navy"
              >
                {copy.allClubs}
              </Button>
            </div>
          </div>
        ) : (
          <div className="fdr-toolbar-card flex flex-col items-center gap-3 rounded-2xl px-6 py-12 text-center">
            <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-navy text-pitch shadow-xs">
              <Users aria-hidden="true" className="size-6" />
            </span>
            <div className="space-y-1">
              <h2 className="font-heading text-base font-extrabold text-navy sm:text-lg">
                {format(copy.emptyGwHeading, { gw: data.gameweekId })}
              </h2>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-500 sm:text-sm">
                {copy.emptyBody}
              </p>
            </div>
          </div>
        )}
      </Container>
    </div>
  );
}
