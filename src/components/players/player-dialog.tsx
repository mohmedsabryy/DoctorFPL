"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Popover as PopoverPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import { History as HistoryIcon, Info, X } from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { PlayerBadges } from "@/components/players/player-badges";
import { TeamBadge } from "@/components/team-badge";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { dirFor, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  PlayerBoardItem,
  PlayerDetail,
  PlayerHistoryItem,
} from "@/lib/player-types";

/**
 * The player dossier.
 *
 * The URL's `?player=` is the open state: closing returns to the list without
 * adding a history entry, so Back still leaves the page rather than reopening
 * the modal. Desktop is a centred 720px sheet; mobile is a bottom sheet.
 */

const TAB_KEYS = ["overview", "expected", "fixtures", "history"] as const;

type PlayerDialogProps = {
  open: boolean;
  player: PlayerBoardItem | null;
  detail: PlayerDetail | null;
  history: PlayerHistoryItem[] | null;
  locale: Locale;
  listHref: string;
};

function CoverStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:items-end">
      <span className="font-heading text-2xl font-extrabold tabular-nums text-white">
        {value}
      </span>
      <span className="text-xs text-white/60">{label}</span>
    </div>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-heading text-3xl font-extrabold tabular-nums text-navy">
        {value}
      </span>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}

/**
 * A tap-safe info affordance styled like the navy tooltip. Radix Tooltip is
 * hover/focus only, so touch would miss it; a popover opens on tap and still
 * opens on pointer-enter for a mouse.
 */
function StatInfo({
  stat,
  text,
  label,
}: {
  stat: string;
  text: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={format(label, { stat })}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") setOpen(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setOpen(false);
          }}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <Info aria-hidden="true" className="size-3.5" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align="start"
          sideOffset={6}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-50 max-w-64 rounded-md bg-navy px-2.5 py-1.5 text-xs leading-relaxed text-white shadow-md outline-none"
        >
          {text}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export function PlayerDialog({
  open,
  player,
  detail,
  history,
  locale,
  listHref,
}: PlayerDialogProps) {
  const router = useRouter();
  const dictionary = getDictionary(locale);
  const copy = dictionary.players;

  if (!player || !detail) return null;

  const notAvailable = dictionary.common.notAvailable;
  const playerName =
    locale === "ar" ? (detail.webNameAr ?? detail.webName) : detail.webName;
  const teamName =
    locale === "ar"
      ? (detail.team.nameAr ?? detail.team.name)
      : detail.team.name;
  const teamShort =
    locale === "ar"
      ? (detail.team.shortNameAr ?? detail.team.shortName)
      : detail.team.shortName;
  const price = format(copy.priceFormat, {
    value: (detail.nowCost / 10).toFixed(1),
  });
  const owned =
    detail.selectedByPercent === null
      ? notAvailable
      : `${detail.selectedByPercent.toFixed(1)}%`;
  const form =
    detail.form === null ? notAvailable : detail.form.toFixed(1);
  const newsText =
    locale === "ar" ? (detail.newsAr ?? detail.news) : detail.news;
  const news =
    newsText && newsText.trim().length > 0 ? newsText : null;
  const fixtures = player.nextFixtures.slice(0, 5);
  const historyRows = history ?? [];

  const decimal = (value: number | null, digits: number) =>
    value === null ? notAvailable : value.toFixed(digits);

  const overviewStats = [
    {
      label: copy.dialog.overview.stats.minutes,
      value: String(detail.minutes),
    },
    {
      label: copy.dialog.overview.stats.pointsPerGame,
      value: decimal(detail.pointsPerGame, 1),
    },
    {
      label: copy.dialog.overview.stats.goals,
      value: String(detail.goalsScored),
    },
    {
      label: copy.dialog.overview.stats.assists,
      value: String(detail.assists),
    },
    {
      label: copy.dialog.overview.stats.bonus,
      value: String(detail.bonus),
    },
    {
      label: copy.dialog.overview.stats.bps,
      value: String(detail.bps),
    },
    {
      label: copy.dialog.overview.stats.cleanSheets,
      value: String(detail.cleanSheets),
    },
    {
      label: copy.dialog.overview.stats.yellowCards,
      value: String(detail.yellowCards),
    },
    {
      label: copy.dialog.overview.stats.redCards,
      value: String(detail.redCards),
    },
    {
      label: copy.dialog.overview.stats.saves,
      value: String(detail.saves),
    },
  ];

  const expectedStats = [
    {
      label: copy.dialog.expected.stats.xg,
      value: decimal(detail.expectedGoals, 2),
      info: copy.dialog.expected.info.xg,
    },
    {
      label: copy.dialog.expected.stats.xa,
      value: decimal(detail.expectedAssists, 2),
      info: copy.dialog.expected.info.xa,
    },
    {
      label: copy.dialog.expected.stats.xgi,
      value: decimal(detail.expectedGoalInvolvements, 2),
      info: copy.dialog.expected.info.xgi,
    },
    {
      label: copy.dialog.expected.stats.ict,
      value: decimal(detail.ictIndex, 1),
      info: copy.dialog.expected.info.ict,
    },
  ];

  function close(): void {
    router.replace(listHref, { scroll: false });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:m-0 max-sm:max-w-none max-sm:rounded-t-2xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=open]:zoom-in-100 sm:max-h-[88dvh] sm:max-w-[var(--players-dialog-width)]"
      >
        <header className="relative shrink-0 bg-navy px-4 pb-5 pt-4 text-white sm:px-6 sm:pb-6 sm:pt-6">
          <DialogClose className="absolute end-4 top-4 z-10 inline-flex size-9 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:end-6 sm:top-6">
            <X aria-hidden="true" className="size-5" />
            <span className="sr-only">{dictionary.common.close}</span>
          </DialogClose>

          <div className="flex flex-col gap-4 pe-10 sm:flex-row sm:items-start sm:gap-6">
            <div className="shrink-0 self-start rounded-md bg-white p-1">
              <PlayerImage
                code={detail.code}
                alt=""
                size={110}
                className="rounded-sm"
              />
            </div>

            <div className="min-w-0 flex-1">
              <DialogTitle
                dir="auto"
                className="font-heading text-3xl font-extrabold leading-none tracking-tight text-white sm:text-4xl"
              >
                {playerName}
              </DialogTitle>

              <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-white/70">
                <TeamBadge
                  code={detail.team.code}
                  shortName={teamShort}
                  className="size-6"
                />
                <span dir="auto">{teamName}</span>
                <span aria-hidden="true">·</span>
                <span dir="ltr">{detail.position.shortName}</span>
              </p>

              <PlayerBadges
                kinds={detail.badgeKinds}
                availability={detail.availability}
                chanceOfPlaying={detail.chanceOfPlaying}
                locale={locale}
                limit={detail.badgeKinds.length}
                tone="navy"
                className="mt-2"
              />

              <DialogDescription className="sr-only">
                {[teamName, detail.position.shortName, price, owned].join(
                  " · "
                )}
              </DialogDescription>
            </div>

            <div className="grid grid-cols-3 gap-4 sm:shrink-0 sm:gap-6">
              <CoverStat label={copy.columns.price} value={price} />
              <CoverStat
                label={copy.dialog.overview.stats.ownership}
                value={owned}
              />
              <CoverStat
                label={copy.dialog.overview.stats.points}
                value={String(detail.totalPoints)}
              />
            </div>
          </div>
        </header>

        <TabsPrimitive.Root
          defaultValue="overview"
          dir={dirFor(locale)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsPrimitive.List className="flex shrink-0 items-center gap-6 overflow-x-auto border-b border-border px-4 sm:px-6">
            {TAB_KEYS.map((tab) => (
              <TabsPrimitive.Trigger
                key={tab}
                value={tab}
                className="relative h-11 shrink-0 whitespace-nowrap px-0.5 text-sm font-medium text-muted-foreground transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-sky after:opacity-0 after:content-[''] hover:text-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=active]:font-semibold data-[state=active]:text-navy data-[state=active]:after:opacity-100"
              >
                {copy.dialog.tabs[tab]}
              </TabsPrimitive.Trigger>
            ))}
          </TabsPrimitive.List>

          <TabsPrimitive.Content
            value="overview"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-3 gap-4 border-b border-border pb-4">
                <HeroStat
                  label={copy.dialog.overview.stats.points}
                  value={String(detail.totalPoints)}
                />
                <HeroStat
                  label={copy.dialog.overview.stats.form}
                  value={form}
                />
                <HeroStat
                  label={copy.dialog.overview.stats.ownership}
                  value={owned}
                />
              </div>

              <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                {overviewStats.map((stat) => (
                  <div
                    key={stat.label}
                    className="flex items-baseline justify-between gap-3 border-b border-border py-2.5"
                  >
                    <dt className="text-sm text-muted-foreground">
                      {stat.label}
                    </dt>
                    <dd className="text-sm font-semibold tabular-nums text-navy">
                      {stat.value}
                    </dd>
                  </div>
                ))}
              </dl>

              {news ? (
                <div className="border-s-2 border-danger ps-3">
                  <h3 className="text-xs font-semibold text-danger">
                    {copy.dialog.overview.news}
                  </h3>
                  <p
                    dir="auto"
                    className="mt-1 text-sm text-muted-foreground"
                  >
                    {news}
                  </p>
                </div>
              ) : null}
            </div>
          </TabsPrimitive.Content>

          <TabsPrimitive.Content
            value="expected"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-4">
              <h3 className="text-sm font-semibold text-navy">
                {copy.dialog.expected.title}
              </h3>

              <dl className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
                {expectedStats.map((stat) => (
                  <div
                    key={stat.label}
                    className="flex items-baseline justify-between gap-3 border-b border-border py-2.5"
                  >
                    <dt className="flex items-center gap-1 text-sm text-muted-foreground">
                      {stat.label}
                      <StatInfo
                        stat={stat.label}
                        text={stat.info}
                        label={copy.dialog.expected.infoLabel}
                      />
                    </dt>
                    <dd className="text-sm font-semibold tabular-nums text-navy">
                      {stat.value}
                    </dd>
                  </div>
                ))}
              </dl>

              <p className="text-xs text-muted-foreground">
                {copy.dialog.expected.seasonTotals}
              </p>
            </div>
          </TabsPrimitive.Content>

          <TabsPrimitive.Content
            value="fixtures"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-navy">
                {copy.dialog.fixtures.title}
              </h3>

              {fixtures.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {copy.dialog.fixtures.empty}
                </p>
              ) : (
                <ul>
                  {fixtures.map((fixture) => (
                    <li
                      key={fixture.fixtureId}
                      className="flex items-center gap-3 border-b border-border py-2.5 last:border-0"
                    >
                      <span className="w-14 shrink-0 text-xs text-muted-foreground">
                        {format(copy.dialog.fixtures.gameweek, {
                          gw: fixture.gameweekId,
                        })}
                      </span>

                      <span className="flex items-center gap-2">
                        <TeamBadge
                          code={fixture.opponent.code}
                          shortName={fixture.opponent.shortName}
                          className="size-5"
                        />
                        <span
                          dir="ltr"
                          className="text-sm font-medium text-navy"
                        >
                          {fixture.opponent.shortName}
                        </span>
                      </span>

                      <FdrChip
                        opponent={fixture.opponent.shortName}
                        suffix={
                          fixture.isHome
                            ? copy.fixtures.homeShort
                            : copy.fixtures.awayShort
                        }
                        difficulty={fixture.difficulty}
                        label={format(copy.fixtures.difficulty, {
                          level: fixture.difficulty ?? "?",
                        })}
                      />

                      <span className="ms-auto text-xs text-muted-foreground">
                        {fixture.kickoffTime ? (
                          <LocalTime
                            iso={fixture.kickoffTime}
                            locale={locale}
                          />
                        ) : (
                          dictionary.fixtures.tbc
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </TabsPrimitive.Content>

          <TabsPrimitive.Content
            value="history"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            {historyRows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <HistoryIcon
                  aria-hidden="true"
                  className="size-8 text-muted-foreground/50"
                />
                <p className="text-sm text-muted-foreground">
                  {copy.dialog.history.empty}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-navy">
                  {copy.dialog.history.title}
                </h3>

                <ul>
                  {historyRows.map((item) => {
                    const details = [
                      `${item.goals} ${copy.dialog.history.short.goals}`,
                      `${item.assists} ${copy.dialog.history.short.assists}`,
                      `${item.bonus} ${copy.dialog.history.short.bonus}`,
                      `${item.bps} ${copy.dialog.history.short.bps}`,
                      `${decimal(
                        item.expectedGoals,
                        2
                      )} ${copy.dialog.history.short.xg}`,
                      `${decimal(
                        item.expectedAssists,
                        2
                      )} ${copy.dialog.history.short.xa}`,
                    ].join(" · ");

                    return (
                      <li
                        key={`${item.gameweekId}-${item.fixtureId}`}
                        className="border-b border-border py-3 last:border-0"
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <span className="font-medium text-navy">
                            {format(copy.dialog.fixtures.gameweek, {
                              gw: item.gameweekId,
                            })}
                          </span>
                          <span className="flex items-center gap-1 text-muted-foreground">
                            <TeamBadge
                              code={item.opponent.code}
                              shortName={item.opponent.shortName}
                              className="size-5"
                            />
                            <span dir="ltr">
                              {item.opponent.shortName}
                            </span>
                            <span>
                              {item.isHome
                                ? copy.fixtures.homeShort
                                : copy.fixtures.awayShort}
                            </span>
                          </span>
                          <span className="ms-auto text-xs text-muted-foreground">
                            {format(copy.dialog.history.minutes, {
                              value: item.minutes,
                            })}
                          </span>
                          <span className="font-semibold tabular-nums text-navy">
                            {format(copy.dialog.history.points, {
                              value: item.points,
                            })}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {details}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </TabsPrimitive.Content>
        </TabsPrimitive.Root>
      </DialogContent>
    </Dialog>
  );
}
