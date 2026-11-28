"use client";

import { useEffect, useState } from "react";
import { Popover as PopoverPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import {
  ArrowLeftRight,
  History as HistoryIcon,
  Info,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
import { PlayerBadges } from "@/components/players/player-badges";
import { formatSetPiecesLabel } from "@/components/players/player-table";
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
import { clubDisplayName } from "@/lib/club-name";
import { formatPlayerDisplayName } from "@/lib/player-names";
import type {
  PlayerBoardItem,
  PlayerHistoryItem,
} from "@/lib/player-types";
import { cn } from "@/lib/utils";

const TAB_KEYS = ["overview", "expected", "fixtures", "history"] as const;

type PlayerDialogProps = {
  open: boolean;
  player: PlayerBoardItem | null;
  initialHistory: PlayerHistoryItem[] | null;
  inSquad: boolean;
  locale: Locale;
  onClose: () => void;
  onFindReplacements: (player: PlayerBoardItem) => void;
  onComparePlayer: (playerId: number) => void;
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
    <div className="flex flex-col gap-0.5 rounded-xl border border-white/12 bg-navy-deep/65 px-3 py-2 text-center sm:items-end sm:text-end">
      <span
        dir="ltr"
        className={cn(
          "font-heading text-xl font-extrabold tabular-nums sm:text-2xl",
          highlight ? "text-pitch" : "text-white"
        )}
      >
        {value}
      </span>
      <span className="text-chart-axis text-white/70">{label}</span>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "positive" | "negative";
}) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-border bg-muted/35 p-3">
      <span
        dir="ltr"
        className={cn(
          "font-heading text-xl font-extrabold tabular-nums sm:text-2xl",
          tone === "positive"
            ? "text-pitch-strong"
            : tone === "negative"
              ? "text-danger"
              : "text-navy"
        )}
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
          className="-my-2 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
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
  initialHistory,
  inSquad,
  locale,
  onClose,
  onFindReplacements,
  onComparePlayer,
}: PlayerDialogProps) {
  const dictionary = getDictionary(locale);
  const enDictionary = getDictionary("en");
  const copy = dictionary.players;

  const [historyMap, setHistoryMap] = useState<
    Record<number, PlayerHistoryItem[]>
  >(() =>
    player && initialHistory && initialHistory.length > 0
      ? { [player.id]: initialHistory }
      : {}
  );
  const [loadingId, setLoadingId] = useState<number | null>(null);

  const playerId = player?.id ?? null;

  useEffect(() => {
    if (!open || playerId === null) return;
    if (historyMap[playerId] !== undefined) return;

    let cancelled = false;
    setLoadingId(playerId);

    fetch(`/api/players/${playerId}/history`)
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((json: { data?: PlayerHistoryItem[] }) => {
        if (cancelled) return;
        setHistoryMap((prev) => ({
          ...prev,
          [playerId]: Array.isArray(json.data) ? json.data : [],
        }));
      })
      .catch(() => {
        if (cancelled) return;
        setHistoryMap((prev) => ({ ...prev, [playerId]: [] }));
      })
      .finally(() => {
        if (!cancelled) setLoadingId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [open, playerId, historyMap]);

  if (!player) return null;

  const notAvailable = dictionary.common.notAvailable;
  const playerName = formatPlayerDisplayName(player, locale);
  const teamName = clubDisplayName(player.team, "en", enDictionary);
  const price = format(copy.priceFormat, {
    value: (player.nowCost / 10).toFixed(1),
  });
  const owned =
    player.selectedByPercent === null
      ? notAvailable
      : `${player.selectedByPercent.toFixed(1)}%`;
  const form = player.form === null ? notAvailable : player.form.toFixed(1);
  const newsText =
    locale === "ar" ? (player.newsAr ?? player.news) : player.news;
  const news = newsText && newsText.trim().length > 0 ? newsText : null;
  const fixtures = player.nextFixtures.slice(0, 5);
  const historyRows = historyMap[player.id] ?? initialHistory ?? [];
  const isHistoryLoading =
    loadingId === player.id && historyMap[player.id] === undefined;

  const net = player.netTransfersEvent ?? 0;
  const netFormatted =
    net === 0
      ? "0"
      : `${net > 0 ? "+" : "-"}${Math.abs(net).toLocaleString("en-US")}`;

  const setPiecesText = formatSetPiecesLabel(player, copy);
  const hasSetPieces = setPiecesText !== copy.tags.setPieceNone;

  const decimal = (value: number | null | undefined, digits: number) =>
    value === null || value === undefined ? notAvailable : value.toFixed(digits);

  const overviewStats = [
    {
      label: copy.dialog.overview.stats.minutes,
      value: String(player.minutes),
    },
    {
      label: copy.dialog.overview.stats.starts,
      value: String(player.starts ?? 0),
    },
    {
      label: copy.dialog.overview.stats.pointsPerGame,
      value: decimal(player.pointsPerGame, 1),
    },
    {
      label: copy.dialog.overview.stats.goals,
      value: String(player.goalsScored ?? 0),
    },
    {
      label: copy.dialog.overview.stats.assists,
      value: String(player.assists ?? 0),
    },
    {
      label: copy.dialog.overview.stats.cleanSheets,
      value: String(player.cleanSheets ?? 0),
    },
    {
      label: copy.dialog.overview.stats.defcon,
      value: String(player.defcon ?? 0),
    },
    {
      label: copy.dialog.overview.stats.defconPer90,
      value: (player.defconPer90 ?? 0).toFixed(1),
    },
    {
      label: copy.dialog.overview.stats.bonus,
      value: String(player.bonus ?? 0),
    },
    {
      label: copy.dialog.overview.stats.bps,
      value: String(player.bps ?? 0),
    },
    {
      label: copy.dialog.overview.stats.saves,
      value: String(player.saves ?? 0),
    },
    {
      label: copy.dialog.overview.stats.yellowCards,
      value: String(player.yellowCards ?? 0),
    },
  ];

  const expectedStats = [
    {
      label: copy.dialog.expected.stats.xg,
      value: decimal(player.expectedGoals, 2),
      raw: player.expectedGoals ?? 0,
      scaleMax: 14,
      info: copy.dialog.expected.info.xg,
    },
    {
      label: copy.dialog.expected.stats.xa,
      value: decimal(player.expectedAssists, 2),
      raw: player.expectedAssists ?? 0,
      scaleMax: 10,
      info: copy.dialog.expected.info.xa,
    },
    {
      label: copy.dialog.expected.stats.xgi90,
      value: (player.xgiPer90 ?? 0).toFixed(2),
      raw: player.xgiPer90 ?? 0,
      scaleMax: 1.15,
      info: copy.dialog.expected.info.xgi90,
    },
    {
      label: copy.dialog.expected.stats.defcon90,
      value: (player.defconPer90 ?? 0).toFixed(1),
      raw: player.defconPer90 ?? 0,
      scaleMax: 13,
      info: copy.dialog.expected.info.defcon90,
    },
    {
      label: copy.dialog.expected.stats.xgi,
      value: decimal(player.expectedGoalInvolvements, 2),
      raw: player.expectedGoalInvolvements ?? 0,
      scaleMax: 20,
      info: copy.dialog.expected.info.xgi,
    },
    {
      label: copy.dialog.expected.stats.ict,
      value: decimal(player.ictIndex, 1),
      raw: player.ictIndex ?? 0,
      scaleMax: 180,
      info: copy.dialog.expected.info.ict,
    },
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-var(--dialog-inset))] flex-col gap-0 overflow-hidden rounded-3xl p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-h-[92dvh] max-sm:max-w-none max-sm:rounded-t-3xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 sm:max-w-[var(--players-dialog-width)]"
      >
        {/* High-Res Broadcast Studio Header */}
        <header className="player-card-stage relative shrink-0 px-4 pt-4 pb-4 text-white sm:px-6 sm:pt-5 sm:pb-5">
          <DialogClose className="absolute end-4 top-4 z-10 inline-flex size-10 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 transition-colors hover:bg-white/20 hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:end-5 sm:top-5">
            <X aria-hidden="true" className="size-4" />
            <span className="sr-only">{dictionary.common.close}</span>
          </DialogClose>

          <div className="flex flex-col gap-4 pe-12 sm:flex-row sm:items-center sm:gap-5">
            <div className="flex size-24 shrink-0 items-end justify-center self-start overflow-hidden rounded-2xl border border-white/15 bg-white/8 px-1.5 pt-1.5 sm:size-28">
              <PlayerImage
                code={player.code}
                alt=""
                size={500}
                className="size-full object-contain object-bottom"
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <PositionBadge
                  positionId={player.position.id}
                  label={player.position.shortName}
                  locale={locale}
                />
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-bold text-white/90">
                  <TeamBadge
                    code={player.team.code}
                    shortName={player.team.shortName}
                    className="size-4"
                  />
                  <span dir="auto">{teamName}</span>
                </span>
                <PlayerBadges
                  availability={player.availability}
                  chanceOfPlaying={player.chanceOfPlaying}
                  inSquad={inSquad}
                  penaltiesOrder={player.penaltiesOrder}
                  showPenaltyTag
                  locale={locale}
                  tone="navy"
                />
              </div>

              <DialogTitle
                dir="auto"
                className="mt-2 font-sans text-2xl font-extrabold leading-tight text-white sm:text-3xl"
              >
                {playerName}
              </DialogTitle>

              <DialogDescription className="sr-only">
                {[teamName, price, owned].join(" · ")}
              </DialogDescription>

              {/* Quick Actions: Find Replacement & Compare */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onFindReplacements(player)}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/18 bg-white/10 px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-white/18 outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <ArrowLeftRight
                    aria-hidden="true"
                    className="size-3.5 text-pitch"
                  />
                  <span>{copy.replacement.sellFromDossier}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onComparePlayer(player.id);
                    onClose();
                  }}
                  className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-white/18 bg-white/10 px-3 py-1 text-xs font-bold text-sky-bright transition-colors hover:bg-white/18 outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  <span>{copy.compare.compareFromDossier}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:shrink-0">
              <CoverStat label={copy.columns.price} value={price} />
              <CoverStat
                label={copy.dialog.overview.stats.ownership}
                value={owned}
              />
              <CoverStat
                label={copy.dialog.overview.stats.points}
                value={String(player.totalPoints)}
                highlight
              />
            </div>
          </div>
        </header>

        {/* 4-Tab Analytical Body */}
        <TabsPrimitive.Root
          defaultValue="overview"
          dir={dirFor(locale)}
          className="flex min-h-0 flex-1 flex-col bg-card"
        >
          <TabsPrimitive.List className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border bg-muted/40 px-4 py-2 sm:px-6">
            {TAB_KEYS.map((tab) => (
              <TabsPrimitive.Trigger
                key={tab}
                value={tab}
                className="min-h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-bold text-muted-foreground transition-colors hover:text-navy outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=active]:bg-navy data-[state=active]:text-white data-[state=active]:shadow-2xs sm:text-sm"
              >
                {copy.dialog.tabs[tab]}
              </TabsPrimitive.Trigger>
            ))}
          </TabsPrimitive.List>

          {/* Tab 1: Overview (Zero Duplicate Metrics!) */}
          <TabsPrimitive.Content
            value="overview"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-4">
              {news ? (
                <div className="rounded-xl border border-danger/30 bg-danger/8 px-4 py-3">
                  <h3 className="text-xs font-extrabold text-danger">
                    {copy.dialog.overview.news}
                  </h3>
                  <p dir="auto" className="mt-1 text-sm font-medium text-navy">
                    {news}
                  </p>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <SummaryTile
                  label={copy.dialog.overview.stats.gwPoints}
                  value={String(player.eventPoints ?? 0)}
                />
                <SummaryTile
                  label={copy.dialog.overview.stats.form}
                  value={form}
                  tone={(player.form ?? 0) >= 6.5 ? "positive" : "default"}
                />
                <SummaryTile
                  label={copy.dialog.overview.stats.valueSeason}
                  value={(player.valueSeason ?? 0).toFixed(1)}
                />
                <SummaryTile
                  label={copy.dialog.overview.stats.netTransfers}
                  value={netFormatted}
                  tone={net > 0 ? "positive" : net < 0 ? "negative" : "default"}
                />
              </div>

              {hasSetPieces ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-strong/20 bg-sky/8 px-4 py-2.5 text-xs sm:text-sm">
                  <span className="font-bold text-navy">
                    {copy.dialog.overview.setPiecesTitle}
                  </span>
                  <span className="font-extrabold text-sky-strong">
                    {setPiecesText}
                  </span>
                </div>
              ) : null}

              <dl className="grid grid-cols-1 gap-x-8 rounded-2xl border border-border bg-muted/20 px-4 py-1.5 sm:grid-cols-2">
                {overviewStats.map((stat) => (
                  <div
                    key={stat.label}
                    className="flex items-baseline justify-between gap-3 border-b border-border/70 py-2.5 last:border-b-0"
                  >
                    <dt className="text-xs font-medium text-muted-foreground sm:text-sm">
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

          {/* Tab 2: Underlying & DEFCON */}
          <TabsPrimitive.Content
            value="expected"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-4">
              <h3 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                {copy.dialog.expected.title}
              </h3>

              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {expectedStats.map((stat) => {
                  const pct = Math.min(
                    100,
                    Math.max(5, Math.round((stat.raw / stat.scaleMax) * 100))
                  );
                  return (
                    <div
                      key={stat.label}
                      className="flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <dt className="flex items-center gap-1 text-xs font-semibold text-muted-foreground">
                          <span>{stat.label}</span>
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
                      <div
                        dir="ltr"
                        className="h-2 w-full overflow-hidden rounded-full bg-border/80"
                      >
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

          {/* Tab 3: Next 5 Premier League Fixtures */}
          <TabsPrimitive.Content
            value="fixtures"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-3">
              <h3 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                {copy.dialog.fixtures.title}
              </h3>

              {fixtures.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {copy.dialog.fixtures.empty}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {fixtures.map((fixture) => {
                    const oppFull = clubDisplayName(
                      {
                        name: fixture.opponent.shortName,
                        shortName: fixture.opponent.shortName,
                      },
                      "en",
                      enDictionary
                    );

                    return (
                      <li
                        key={fixture.fixtureId}
                        className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/25 px-3.5 py-2.5"
                      >
                        <span className="w-16 shrink-0 text-xs font-extrabold text-muted-foreground tabular-nums">
                          {format(copy.dialog.fixtures.gameweek, {
                            gw: fixture.gameweekId,
                          })}
                        </span>

                        <span className="flex min-w-0 items-center gap-2">
                          <TeamBadge
                            code={fixture.opponent.code}
                            shortName={fixture.opponent.shortName}
                            className="size-5 shrink-0"
                          />
                          <span className="truncate text-sm font-bold text-navy">
                            {oppFull}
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

                        <span className="ms-auto text-xs font-semibold text-muted-foreground tabular-nums">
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
                    );
                  })}
                </ul>
              )}
            </div>
          </TabsPrimitive.Content>

          {/* Tab 4: Live 2026/27 Match-by-Match GW Log */}
          <TabsPrimitive.Content
            value="history"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            {isHistoryLoading ? (
              <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-border bg-muted/20 py-14 text-center">
                <Loader2
                  aria-hidden="true"
                  className="size-6 animate-spin text-sky-strong motion-reduce:animate-none"
                />
                <p className="text-xs font-semibold text-muted-foreground sm:text-sm">
                  {copy.dialog.history.loading}
                </p>
              </div>
            ) : historyRows.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-muted/20 py-12 text-center">
                <HistoryIcon
                  aria-hidden="true"
                  className="size-7 text-muted-foreground/50"
                />
                <p className="text-sm text-muted-foreground">
                  {copy.dialog.history.empty}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <h3 className="font-sans text-sm font-extrabold text-navy sm:text-base">
                  {copy.dialog.history.title}
                </h3>

                <ul className="flex flex-col gap-2">
                  {historyRows.map((item) => {
                    const oppFull = clubDisplayName(
                      {
                        name: item.opponent.shortName,
                        shortName: item.opponent.shortName,
                      },
                      "en",
                      enDictionary
                    );

                    const breakdown: string[] = [];
                    if (item.goals > 0) {
                      breakdown.push(
                        `${item.goals} ${copy.dialog.history.short.goals}`
                      );
                    }
                    if (item.assists > 0) {
                      breakdown.push(
                        `${item.assists} ${copy.dialog.history.short.assists}`
                      );
                    }
                    if ((item.cleanSheets ?? 0) > 0) {
                      breakdown.push(copy.dialog.history.short.cleanSheet);
                    }
                    if ((item.defcon ?? 0) > 0) {
                      breakdown.push(
                        `${item.defcon} ${copy.dialog.history.short.defcon}`
                      );
                    }
                    if ((item.saves ?? 0) > 0) {
                      breakdown.push(
                        `${item.saves} ${copy.dialog.history.short.saves}`
                      );
                    }
                    if (item.bonus > 0) {
                      breakdown.push(
                        `+${item.bonus} ${copy.dialog.history.short.bonus}`
                      );
                    }
                    breakdown.push(
                      `${item.bps} ${copy.dialog.history.short.bps}`
                    );
                    if (item.expectedGoals !== null) {
                      breakdown.push(
                        `${item.expectedGoals.toFixed(2)} ${copy.dialog.history.short.xg}`
                      );
                    }
                    if (item.expectedAssists !== null) {
                      breakdown.push(
                        `${item.expectedAssists.toFixed(2)} ${copy.dialog.history.short.xa}`
                      );
                    }

                    const hasScore =
                      typeof item.homeScore === "number" &&
                      typeof item.awayScore === "number";

                    return (
                      <li
                        key={`${item.gameweekId}-${item.fixtureId}`}
                        className="rounded-xl border border-border bg-muted/25 px-3.5 py-2.5"
                      >
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm">
                          <span className="font-extrabold text-navy tabular-nums">
                            {format(copy.dialog.fixtures.gameweek, {
                              gw: item.gameweekId,
                            })}
                          </span>

                          <span className="flex items-center gap-1.5 font-bold text-navy">
                            <TeamBadge
                              code={item.opponent.code}
                              shortName={item.opponent.shortName}
                              className="size-4 shrink-0"
                            />
                            <span>{oppFull}</span>
                            <span className="text-xs font-semibold text-muted-foreground">
                              ({item.isHome
                                ? copy.fixtures.homeShort
                                : copy.fixtures.awayShort})
                            </span>
                          </span>

                          {hasScore ? (
                            <span
                              dir="ltr"
                              className="rounded-md bg-muted px-2 py-0.5 font-heading text-xs font-extrabold tabular-nums text-navy"
                            >
                              {item.homeScore} - {item.awayScore}
                            </span>
                          ) : null}

                          <span className="ms-auto text-xs font-semibold text-muted-foreground tabular-nums">
                            {format(copy.dialog.history.minutes, {
                              value: item.minutes,
                            })}
                          </span>

                          <span
                            className={cn(
                              "rounded-lg px-2.5 py-0.5 font-heading text-sm font-extrabold tabular-nums",
                              item.points >= 6
                                ? "bg-pitch-soft text-pitch-strong"
                                : "bg-navy text-white"
                            )}
                          >
                            {format(copy.dialog.history.points, {
                              value: item.points,
                            })}
                          </span>
                        </div>

                        <p
                          dir="auto"
                          className="mt-1.5 text-chart-axis font-medium text-muted-foreground sm:text-xs"
                        >
                          {breakdown.join(" · ")}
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
