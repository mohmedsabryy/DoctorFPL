"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Popover as PopoverPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import { History as HistoryIcon, Info, X } from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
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

const TAB_KEYS = ["overview", "expected", "fixtures", "history"] as const;

type PlayerDialogProps = {
  open: boolean;
  player: PlayerBoardItem | null;
  detail: PlayerDetail | null;
  history: PlayerHistoryItem[] | null;
  locale: Locale;
  listHref: string;
};

function CoverStat({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-white/12 bg-navy-deep/65 px-3 py-2 sm:items-end">
      <span
        dir="ltr"
        className={`font-heading text-2xl font-extrabold tabular-nums ${
          highlight ? "text-pitch" : "text-white"
        }`}
      >
        {value}
      </span>
      <span className="text-xs text-white/65">{label}</span>
    </div>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-muted/40 p-3">
      <span
        dir="ltr"
        className="font-heading text-2xl font-extrabold tabular-nums text-navy sm:text-3xl"
      >
        {value}
      </span>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  );
}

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
          className="-my-2 inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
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
          className="z-50 max-w-64 rounded-xl bg-navy px-3 py-2 text-xs leading-relaxed text-white shadow-lg outline-none"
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
      raw: detail.expectedGoals ?? 0,
      scaleMax: 12,
      info: copy.dialog.expected.info.xg,
    },
    {
      label: copy.dialog.expected.stats.xa,
      value: decimal(detail.expectedAssists, 2),
      raw: detail.expectedAssists ?? 0,
      scaleMax: 10,
      info: copy.dialog.expected.info.xa,
    },
    {
      label: copy.dialog.expected.stats.xgi,
      value: decimal(detail.expectedGoalInvolvements, 2),
      raw: detail.expectedGoalInvolvements ?? 0,
      scaleMax: 18,
      info: copy.dialog.expected.info.xgi,
    },
    {
      label: copy.dialog.expected.stats.ict,
      value: decimal(detail.ictIndex, 1),
      raw: detail.ictIndex ?? 0,
      scaleMax: 160,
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
        className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-3xl p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-w-none max-sm:rounded-t-3xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=open]:zoom-in-100 sm:max-h-[88dvh] sm:max-w-[var(--players-dialog-width)]"
      >
        {/* Trading Card Header */}
        <header className="bg-pitch-card relative shrink-0 px-4 pt-5 pb-5 text-white sm:px-6 sm:pt-6 sm:pb-6">
          <DialogClose className="absolute end-4 top-4 z-10 inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 transition-colors hover:bg-white/20 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-none sm:end-6 sm:top-5">
            <X aria-hidden="true" className="size-5" />
            <span className="sr-only">{dictionary.common.close}</span>
          </DialogClose>

          <div className="flex flex-col gap-4 pe-12 sm:flex-row sm:items-center sm:gap-5">
            <div className="shrink-0 self-start rounded-2xl border border-white/15 bg-white/10 p-1.5 backdrop-blur-xs">
              <PlayerImage
                code={detail.code}
                alt=""
                size={110}
                className="rounded-xl"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <PositionBadge
                  positionId={detail.position.id}
                  label={detail.position.shortName}
                />
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-bold text-white/90">
                  <TeamBadge
                    code={detail.team.code}
                    shortName={teamShort}
                    className="size-4"
                  />
                  <span dir="auto">{teamName}</span>
                </span>
              </div>

              <DialogTitle
                dir="auto"
                className="mt-2 font-heading text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl"
              >
                {playerName}
              </DialogTitle>

              <PlayerBadges
                kinds={detail.badgeKinds}
                availability={detail.availability}
                chanceOfPlaying={detail.chanceOfPlaying}
                locale={locale}
                limit={detail.badgeKinds.length}
                tone="navy"
                className="mt-2.5"
              />

              <DialogDescription className="sr-only">
                {[teamName, detail.position.shortName, price, owned].join(
                  " · "
                )}
              </DialogDescription>
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:shrink-0">
              <CoverStat label={copy.columns.price} value={price} />
              <CoverStat
                label={copy.dialog.overview.stats.ownership}
                value={owned}
              />
              <CoverStat
                label={copy.dialog.overview.stats.points}
                value={String(detail.totalPoints)}
                highlight
              />
            </div>
          </div>
        </header>

        <TabsPrimitive.Root
          defaultValue="overview"
          dir={dirFor(locale)}
          className="flex min-h-0 flex-1 flex-col bg-card"
        >
          <TabsPrimitive.List className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-border bg-muted/40 px-4 py-2 sm:px-6">
            {TAB_KEYS.map((tab) => (
              <TabsPrimitive.Trigger
                key={tab}
                value={tab}
                className="min-h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-bold text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none data-[state=active]:bg-navy data-[state=active]:text-white data-[state=active]:shadow-2xs"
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
              {news ? (
                <div className="rounded-xl border border-danger/30 bg-danger/8 px-4 py-3">
                  <h3 className="text-xs font-extrabold tracking-wide text-danger uppercase">
                    {copy.dialog.overview.news}
                  </h3>
                  <p dir="auto" className="mt-1 text-sm font-medium text-navy">
                    {news}
                  </p>
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-3">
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

              <dl className="grid grid-cols-1 gap-x-8 rounded-2xl border border-border bg-muted/20 px-4 py-2 sm:grid-cols-2">
                {overviewStats.map((stat) => (
                  <div
                    key={stat.label}
                    className="flex items-baseline justify-between gap-3 border-b border-border py-2.5 last:border-b-0"
                  >
                    <dt className="text-sm text-muted-foreground">
                      {stat.label}
                    </dt>
                    <dd
                      dir="ltr"
                      className="font-heading text-base font-extrabold tabular-nums text-navy"
                    >
                      {stat.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          </TabsPrimitive.Content>

          <TabsPrimitive.Content
            value="expected"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-4">
              <h3 className="font-heading text-base font-extrabold text-navy">
                {copy.dialog.expected.title}
              </h3>

              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {expectedStats.map((stat) => {
                  const pct = Math.min(
                    100,
                    Math.max(4, Math.round((stat.raw / stat.scaleMax) * 100))
                  );
                  return (
                    <div
                      key={stat.label}
                      className="flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <dt className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                          {stat.label}
                          <StatInfo
                            stat={stat.label}
                            text={stat.info}
                            label={copy.dialog.expected.infoLabel}
                          />
                        </dt>
                        <dd
                          dir="ltr"
                          className="font-heading text-xl font-extrabold tabular-nums text-navy"
                        >
                          {stat.value}
                        </dd>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-border/80">
                        <div
                          className="h-full rounded-full bg-pitch-strong transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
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
              <h3 className="font-heading text-base font-extrabold text-navy">
                {copy.dialog.fixtures.title}
              </h3>

              {fixtures.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {copy.dialog.fixtures.empty}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {fixtures.map((fixture) => (
                    <li
                      key={fixture.fixtureId}
                      className="flex items-center gap-3 rounded-xl border border-border bg-muted/25 px-3.5 py-2.5"
                    >
                      <span className="w-16 shrink-0 font-heading text-xs font-extrabold text-muted-foreground">
                        {format(copy.dialog.fixtures.gameweek, {
                          gw: fixture.gameweekId,
                        })}
                      </span>

                      <span className="flex items-center gap-2">
                        <TeamBadge
                          code={fixture.opponent.code}
                          shortName={fixture.opponent.shortName}
                          className="size-6"
                        />
                        <span
                          dir="ltr"
                          className="text-sm font-bold text-navy"
                        >
                          {fixture.opponent.shortName}
                        </span>
                      </span>

                      <FdrChip
                        opponent={fixture.opponent.shortName}
                        suffix={
                          fixture.isHome
                            ? copy.fixtures.homeBadge
                            : copy.fixtures.awayBadge
                        }
                        difficulty={fixture.difficulty}
                        label={format(copy.fixtures.difficulty, {
                          level: fixture.difficulty ?? "?",
                        })}
                      />

                      <span className="ms-auto text-xs font-semibold text-muted-foreground">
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
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-muted/20 py-12 text-center">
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
                <h3 className="font-heading text-base font-extrabold text-navy">
                  {copy.dialog.history.title}
                </h3>

                <ul className="flex flex-col gap-2">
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
                        className="rounded-xl border border-border bg-muted/25 p-3.5"
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                          <span className="font-heading font-extrabold text-navy">
                            {format(copy.dialog.fixtures.gameweek, {
                              gw: item.gameweekId,
                            })}
                          </span>
                          <span className="flex items-center gap-1.5 font-semibold text-muted-foreground">
                            <TeamBadge
                              code={item.opponent.code}
                              shortName={item.opponent.shortName}
                              className="size-5"
                            />
                            <span dir="ltr">{item.opponent.shortName}</span>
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
                          <span className="rounded-md bg-pitch-soft px-2 py-0.5 font-heading font-extrabold tabular-nums text-pitch-strong">
                            {format(copy.dialog.history.points, {
                              value: item.points,
                            })}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-muted-foreground">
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
