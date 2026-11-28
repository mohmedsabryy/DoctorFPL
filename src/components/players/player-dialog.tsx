"use client";

import { useEffect, useState } from "react";
import { Popover as PopoverPrimitive, Tabs as TabsPrimitive } from "radix-ui";
import {
  ArrowLeftRight,
  ChevronDown,
  History as HistoryIcon,
  Info,
  Loader2,
  X,
} from "lucide-react";
import { FdrChip } from "@/components/fdr/fdr-chip";
import { LocalTime } from "@/components/local-time";
import { PlayerImage } from "@/components/player-image";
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
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import { clubDisplayName } from "@/lib/club-name";
import { formatPlayerDisplayName } from "@/lib/player-names";
import { parsePlayerInjury } from "@/lib/player-news";
import type {
  NextFixture,
  PlayerBoardItem,
  PlayerHistoryItem,
  PlayerXptsBreakdown,
} from "@/lib/player-types";
import { cn } from "@/lib/utils";

const TAB_KEYS = ["stats", "fixtures", "history"] as const;

type PlayerDialogProps = {
  open: boolean;
  player: PlayerBoardItem | null;
  initialHistory: PlayerHistoryItem[] | null;
  teamFixtures: NextFixture[];
  inSquad: boolean;
  locale: Locale;
  onClose: () => void;
  onFindReplacements: (player: PlayerBoardItem) => void;
  onComparePlayer: (playerId: number) => void;
};

function GoalStatIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="size-3.5 shrink-0 text-pitch-strong"
    >
      <circle
        cx="8"
        cy="8"
        r="6.25"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <polygon
        points="8,4.9 10.7,6.9 9.7,10.1 6.3,10.1 5.3,6.9"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function AssistStatIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="size-3.5 shrink-0 text-sky-strong"
    >
      <path
        d="M2.5 11.5C4.5 7.2 8.2 5.2 13 5.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M10.4 3L13.3 5.2L10.6 7.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="3" cy="11.8" r="1.4" fill="currentColor" />
    </svg>
  );
}

function CleanSheetStatIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className="size-3.5 shrink-0 text-pitch-strong"
    >
      <path
        d="M8 2.1L13 4V7.8C13 10.9 10.9 13.1 8 14.1C5.1 13.1 3 10.9 3 7.8V4L8 2.1Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M5.9 8.1L7.3 9.5L10.3 6.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HeaderKpiBox({
  label,
  value,
  highlight = false,
  accentSky = false,
  infoNode,
}: {
  label: string;
  value: string;
  highlight?: boolean;
  accentSky?: boolean;
  infoNode?: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-start justify-center gap-0.5 rounded-xl border border-white/14 bg-navy-deep/65 px-2 py-1.5 text-start sm:px-3 sm:py-2">
      <div className="flex w-full min-w-0 items-center justify-between gap-1">
        <span className="min-w-0 text-chip-gw font-semibold leading-tight text-white/75">
          {label}
        </span>
        {infoNode}
      </div>
      <span
        className={cn(
          "font-heading text-base font-extrabold leading-tight tabular-nums sm:text-xl",
          highlight
            ? "text-pitch"
            : accentSky
              ? "text-sky-bright"
              : "text-white"
        )}
      >
        <bdi dir="ltr">{value}</bdi>
      </span>
    </div>
  );
}

function PulseTile({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1 rounded-xl border border-border bg-muted/35 px-3 py-2.5 text-start sm:px-4 sm:py-3">
      <span className="font-heading text-xl font-extrabold leading-tight tabular-nums text-navy sm:text-2xl">
        <bdi dir="ltr">{value}</bdi>
      </span>
      <span className="text-chart-axis font-semibold leading-snug text-muted-foreground sm:text-xs">
        {label}
      </span>
    </div>
  );
}

function TransfersPulseTile({
  label,
  netValue,
  net,
  inLabel,
  outLabel,
}: {
  label: string;
  netValue: string;
  net: number;
  inLabel: string;
  outLabel: string;
}) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1 rounded-xl border border-border bg-muted/35 px-3 py-2.5 text-start sm:px-4 sm:py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
        <span
          className={cn(
            "font-heading text-xl font-extrabold leading-tight tabular-nums sm:text-2xl",
            net > 0
              ? "text-pitch-strong"
              : net < 0
                ? "text-danger"
                : "text-navy"
          )}
        >
          <bdi dir="ltr">{netValue}</bdi>
        </span>
        <span className="text-chart-axis font-semibold text-muted-foreground sm:text-xs">
          {label}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-chip-gw font-bold tabular-nums sm:text-xs">
        <span className="text-pitch-strong">{inLabel}</span>
        <span aria-hidden="true" className="text-border">
          ·
        </span>
        <span className="text-danger">{outLabel}</span>
      </div>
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
          className="-my-2 inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Info aria-hidden="true" className="size-3.5" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-50 max-w-64 rounded-xl bg-navy px-3 py-2 text-xs leading-relaxed text-white shadow-lg outline-none"
        >
          {text}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function XptsBreakdownInfo({
  breakdown,
  isKeeper,
  isForward,
  copy,
  infoAriaLabel,
  onDark = false,
}: {
  breakdown: PlayerXptsBreakdown | null | undefined;
  isKeeper: boolean;
  isForward: boolean;
  copy: Dictionary["players"]["dialog"]["xpts"];
  infoAriaLabel: string;
  onDark?: boolean;
}) {
  const [open, setOpen] = useState(false);

  const signed = (val: number) => {
    const safe = Number.isFinite(val) ? val : 0;
    return `${safe >= 0 ? "+" : ""}${safe.toFixed(1)}`;
  };

  const hasValidBreakdown =
    Boolean(breakdown) &&
    Number.isFinite(breakdown?.total) &&
    (breakdown?.total ?? 0) > 0;

  const rows =
    breakdown && hasValidBreakdown
      ? [
          { label: copy.compAppearance, value: signed(breakdown.appearance) },
          { label: copy.compAttack, value: signed(breakdown.attack) },
          ...(!isForward
            ? [
                {
                  label: copy.compCleanSheet,
                  value: signed(breakdown.cleanSheet),
                },
              ]
            : []),
          {
            label: isKeeper ? copy.compSaves : copy.compDefcon,
            value: signed(breakdown.defconOrSaves),
          },
          { label: copy.compBonusNet, value: signed(breakdown.bonusNet) },
        ]
      : [];

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={infoAriaLabel}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") setOpen(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setOpen(false);
          }}
          className={cn(
            "-my-1 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none",
            onDark
              ? "text-white/65 hover:text-pitch focus-visible:ring-white/70"
              : "text-muted-foreground hover:text-navy focus-visible:ring-ring/50"
          )}
        >
          <Info aria-hidden="true" className="size-3" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side="bottom"
          align="center"
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-50 w-68 max-w-[calc(100vw-var(--dialog-inset))] rounded-2xl border border-white/12 bg-navy p-3.5 text-xs text-white shadow-xl outline-none"
        >
          {breakdown && hasValidBreakdown && breakdown.gameweekId !== null ? (
            <div className="flex flex-col gap-2">
              <p className="font-sans text-xs font-extrabold text-pitch">
                {format(copy.popoverTitle, {
                  gw: breakdown.gameweekId,
                  opponents: breakdown.opponents.join(" + "),
                })}
              </p>

              <div className="flex flex-col gap-1 border-y border-white/12 py-2">
                {rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="text-white/80">{row.label}</span>
                    <bdi
                      dir="ltr"
                      className="font-heading font-extrabold tabular-nums text-white"
                    >
                      {row.value}
                    </bdi>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 font-extrabold">
                <span className="text-white">{copy.compTotal}</span>
                <bdi
                  dir="ltr"
                  className="font-heading text-sm text-pitch tabular-nums"
                >
                  {breakdown.total.toFixed(1)}
                </bdi>
              </div>

              <p className="text-chip-gw leading-relaxed text-white/65">
                {copy.note}
              </p>
            </div>
          ) : (
            <p className="leading-relaxed text-white/85">
              {copy.popoverUnavailable}
            </p>
          )}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function extractSetPiecePills(
  player: PlayerBoardItem,
  copy: Dictionary["players"]
): string[] {
  const pills: string[] = [];
  if (player.penaltiesOrder === 1) {
    pills.push(copy.tags.penaltiesFirst);
  } else if (player.penaltiesOrder === 2) {
    pills.push(copy.tags.penaltiesSecond);
  }
  if (player.cornersOrder === 1) {
    pills.push(copy.tags.corners);
  }
  if (player.freekicksOrder === 1) {
    pills.push(copy.tags.freekicks);
  }
  return pills;
}

function formatCompactSignedTransfers(net: number): string {
  if (net === 0) return "0";
  const sign = net > 0 ? "+" : "-";
  const abs = Math.abs(net);
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toFixed(2)}m`;
  }
  if (abs >= 1_000) {
    return `${sign}${(abs / 1_000).toFixed(1)}k`;
  }
  return `${sign}${abs}`;
}

function formatCompactCount(count: number): string {
  const safe = Math.max(0, Math.trunc(count));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2)}m`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(1)}k`;
  }
  return String(safe);
}

type PointsReceiptLine = {
  key: string;
  label: string;
  statValue: string;
  points: number;
};

function buildMatchPointsReceipt(
  item: PlayerHistoryItem,
  posId: number,
  copy: Dictionary["players"]
): PointsReceiptLine[] {
  const receiptCopy = copy.dialog.history.receipt;
  const isKeeper = posId === 1;
  const isForward = posId === 4;
  const lines: PointsReceiptLine[] = [];

  if (item.minutes > 0) {
    lines.push({
      key: "minutes",
      label: receiptCopy.minutes,
      statValue: format(copy.dialog.history.minutes, { value: item.minutes }),
      points: item.minutes >= 60 ? 2 : 1,
    });
  }

  if (item.goals > 0) {
    const perGoal = posId === 1 ? 10 : posId === 2 ? 6 : posId === 3 ? 5 : 4;
    lines.push({
      key: "goals",
      label: receiptCopy.goals,
      statValue: String(item.goals),
      points: item.goals * perGoal,
    });
  }

  if (item.assists > 0) {
    lines.push({
      key: "assists",
      label: receiptCopy.assists,
      statValue: String(item.assists),
      points: item.assists * 3,
    });
  }

  if (!isForward && (item.cleanSheets ?? 0) > 0 && item.minutes >= 60) {
    lines.push({
      key: "cs",
      label: receiptCopy.cleanSheet,
      statValue: String(item.cleanSheets ?? 1),
      points: posId <= 2 ? 4 : 1,
    });
  }

  const defconCount = item.defcon ?? 0;
  const defconThreshold = posId === 2 ? 10 : 12;
  if (!isKeeper && defconCount >= defconThreshold) {
    lines.push({
      key: "defcon",
      label: receiptCopy.defcon,
      statValue: String(defconCount),
      points: 2,
    });
  }

  const savesCount = item.saves ?? 0;
  if (isKeeper && savesCount >= 3) {
    lines.push({
      key: "saves",
      label: receiptCopy.saves,
      statValue: String(savesCount),
      points: Math.floor(savesCount / 3),
    });
  }

  const penSaved = item.penaltiesSaved ?? 0;
  if (penSaved > 0) {
    lines.push({
      key: "penSaved",
      label: receiptCopy.penaltiesSaved,
      statValue: String(penSaved),
      points: penSaved * 5,
    });
  }

  if (item.bonus > 0) {
    lines.push({
      key: "bonus",
      label: receiptCopy.bonus,
      statValue: `${item.bps} ${copy.dialog.history.short.bps}`,
      points: item.bonus,
    });
  }

  const conceded = item.goalsConceded ?? 0;
  if ((posId === 1 || posId === 2) && conceded >= 2 && item.minutes > 0) {
    lines.push({
      key: "conceded",
      label: receiptCopy.goalsConceded,
      statValue: String(conceded),
      points: -Math.floor(conceded / 2),
    });
  }

  const yellows = item.yellowCards ?? 0;
  if (yellows > 0) {
    lines.push({
      key: "yellow",
      label: receiptCopy.yellowCard,
      statValue: String(yellows),
      points: -yellows,
    });
  }

  const reds = item.redCards ?? 0;
  if (reds > 0) {
    lines.push({
      key: "red",
      label: receiptCopy.redCard,
      statValue: String(reds),
      points: -3 * reds,
    });
  }

  const penMissed = item.penaltiesMissed ?? 0;
  if (penMissed > 0) {
    lines.push({
      key: "penMissed",
      label: receiptCopy.penaltiesMissed,
      statValue: String(penMissed),
      points: -2 * penMissed,
    });
  }

  const ownGoals = item.ownGoals ?? 0;
  if (ownGoals > 0) {
    lines.push({
      key: "ownGoal",
      label: receiptCopy.ownGoal,
      statValue: String(ownGoals),
      points: -2 * ownGoals,
    });
  }

  const computedSum = lines.reduce((acc, line) => acc + line.points, 0);
  const diff = item.points - computedSum;
  if (diff !== 0 && (item.minutes > 0 || item.points !== 0)) {
    lines.push({
      key: "adjustment",
      label: receiptCopy.adjustment,
      statValue: "—",
      points: diff,
    });
  }

  return lines;
}

export function PlayerDialog({
  open,
  player,
  initialHistory,
  teamFixtures,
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
  const [expandedFixturesId, setExpandedFixturesId] = useState<number | null>(
    null
  );
  const [openMatchesByPlayer, setOpenMatchesByPlayer] = useState<
    Record<number, Record<string, boolean>>
  >({});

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
  const posId = player.position.id;
  const isKeeper = posId === 1;
  const isDefender = posId === 2;
  const isForward = posId === 4;

  const playerName = formatPlayerDisplayName(player, locale);
  const teamName = clubDisplayName(player.team, "en", enDictionary);
  const price = format(copy.priceFormat, {
    value: (player.nowCost / 10).toFixed(1),
  });
  const owned =
    player.selectedByPercent === null
      ? notAvailable
      : `${player.selectedByPercent.toFixed(1)}%`;

  const parsedInjury = parsePlayerInjury({
    news: player.news,
    newsAr: player.newsAr,
    availability: player.availability,
    chanceOfPlaying: player.chanceOfPlaying,
    locale,
    dictionary,
  });

  const nowMs = Date.now();
  const allUpcoming = (
    teamFixtures.length > 0 ? teamFixtures : player.nextFixtures
  ).filter((fix) => !fix.kickoffTime || Date.parse(fix.kickoffTime) > nowMs);
  const expandedFixtures = expandedFixturesId === player.id;
  const visibleFixtures = expandedFixtures
    ? allUpcoming
    : allUpcoming.slice(0, 5);
  const extraFixturesCount = Math.max(0, allUpcoming.length - 5);

  const rawHistoryRows = historyMap[player.id] ?? initialHistory ?? [];
  const hasLoadedHistory =
    historyMap[player.id] !== undefined ||
    (initialHistory !== null && initialHistory.length > 0);
  const playedHistoryRows = rawHistoryRows.filter(
    (item) =>
      (typeof item.homeScore === "number" &&
        typeof item.awayScore === "number") ||
      item.minutes > 0 ||
      item.points !== 0
  );
  const isHistoryLoading =
    loadingId === player.id && historyMap[player.id] === undefined;

  const defconThreshold = posId === 2 ? 10 : 12;
  const seasonDefconTotal = player.defcon ?? 0;
  const defconPointsEarned: number | null = isKeeper
    ? null
    : seasonDefconTotal < defconThreshold
      ? 0
      : hasLoadedHistory
        ? playedHistoryRows.reduce(
            (sum, row) =>
              sum + ((row.defcon ?? 0) >= defconThreshold ? 2 : 0),
            0
          )
        : null;

  const net = player.netTransfersEvent ?? 0;
  const netCompact = formatCompactSignedTransfers(net);
  const transfersLabel =
    player.transfersGameweekId !== null &&
    player.transfersGameweekId !== undefined
      ? format(copy.dialog.overview.stats.netTransfersGw, {
          gw: player.transfersGameweekId,
        })
      : copy.dialog.overview.stats.netTransfers;
  const transfersInCompact = format(
    copy.dialog.overview.stats.transfersInLabel,
    { count: formatCompactCount(player.transfersInEvent ?? 0) }
  );
  const transfersOutCompact = format(
    copy.dialog.overview.stats.transfersOutLabel,
    { count: formatCompactCount(player.transfersOutEvent ?? 0) }
  );

  const xPtsData = player.xPtsBreakdown ?? null;
  const rawXptsNumeric =
    xPtsData !== null && Number.isFinite(xPtsData.total)
      ? xPtsData.total
      : player.epNext !== null &&
          player.epNext !== undefined &&
          Number.isFinite(player.epNext)
        ? player.epNext
        : 0;
  const xPtsValue = rawXptsNumeric.toFixed(1);
  const xPtsNumeric = rawXptsNumeric;
  const xPtsLabel =
    xPtsData?.gameweekId !== null && xPtsData?.gameweekId !== undefined
      ? format(copy.dialog.xpts.labelGw, { gw: xPtsData.gameweekId })
      : copy.dialog.xpts.labelFallback;

  const setPiecePills = extractSetPiecePills(player, copy);

  const decimal = (value: number | null | undefined, digits: number) =>
    value === null || value === undefined ? notAvailable : value.toFixed(digits);

  const startsCount = player.starts ?? 0;
  const teamFinished = player.teamFinishedFixtures ?? 0;
  const startsDisplay =
    teamFinished > 0 ? `${startsCount}/${teamFinished}` : String(startsCount);
  const startedAllMatches = teamFinished > 0 && startsCount >= teamFinished;

  const yellowCount = player.yellowCards ?? 0;
  const redCount = player.redCards ?? 0;

  type SeasonStatItem =
    | {
        kind: "text";
        label: string;
        value: string;
        icon?: "goal" | "assist" | "cs";
        highlightPitch?: boolean;
      }
    | {
        kind: "defcon";
        label: string;
        total: number;
        earnedPts: number | null;
      }
    | { kind: "cards"; label: string; yellow: number; red: number };

  const seasonStats: SeasonStatItem[] = isKeeper
    ? [
        {
          kind: "text",
          label: copy.dialog.overview.stats.minutes,
          value: String(player.minutes),
        },
        {
          kind: "text",
          label: copy.dialog.overview.stats.starts,
          value: startsDisplay,
          highlightPitch: startedAllMatches,
        },
        {
          kind: "text",
          label: copy.dialog.overview.stats.cleanSheets,
          value: String(player.cleanSheets ?? 0),
          icon: "cs",
        },
        {
          kind: "text",
          label: copy.dialog.overview.stats.saves,
          value: String(player.saves ?? 0),
        },
        {
          kind: "text",
          label: copy.dialog.overview.stats.savesPer90,
          value: (player.savesPer90 ?? 0).toFixed(1),
        },
        {
          kind: "text",
          label: copy.dialog.overview.stats.goalsConceded,
          value: String(player.goalsConceded ?? 0),
        },
        {
          kind: "text",
          label: copy.dialog.overview.stats.bonus,
          value: String(player.bonus ?? 0),
        },
        {
          kind: "cards",
          label: copy.dialog.overview.stats.cards,
          yellow: yellowCount,
          red: redCount,
        },
      ]
    : isForward
      ? [
          {
            kind: "text",
            label: copy.dialog.overview.stats.minutes,
            value: String(player.minutes),
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.starts,
            value: startsDisplay,
            highlightPitch: startedAllMatches,
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.goals,
            value: String(player.goalsScored ?? 0),
            icon: "goal",
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.assists,
            value: String(player.assists ?? 0),
            icon: "assist",
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.goalInvolvements,
            value: String((player.goalsScored ?? 0) + (player.assists ?? 0)),
          },
          {
            kind: "defcon",
            label: copy.dialog.overview.stats.defcon,
            total: seasonDefconTotal,
            earnedPts: defconPointsEarned,
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.bonus,
            value: String(player.bonus ?? 0),
          },
          {
            kind: "cards",
            label: copy.dialog.overview.stats.cards,
            yellow: yellowCount,
            red: redCount,
          },
        ]
      : [
          {
            kind: "text",
            label: copy.dialog.overview.stats.minutes,
            value: String(player.minutes),
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.starts,
            value: startsDisplay,
            highlightPitch: startedAllMatches,
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.goals,
            value: String(player.goalsScored ?? 0),
            icon: "goal",
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.assists,
            value: String(player.assists ?? 0),
            icon: "assist",
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.cleanSheets,
            value: String(player.cleanSheets ?? 0),
            icon: "cs",
          },
          {
            kind: "defcon",
            label: copy.dialog.overview.stats.defcon,
            total: seasonDefconTotal,
            earnedPts: defconPointsEarned,
          },
          {
            kind: "text",
            label: copy.dialog.overview.stats.bonus,
            value: String(player.bonus ?? 0),
          },
          {
            kind: "cards",
            label: copy.dialog.overview.stats.cards,
            yellow: yellowCount,
            red: redCount,
          },
        ];

  const xgcTotal = player.expectedGoalsConceded ?? 0;
  const goalsPreventedRaw = xgcTotal - (player.goalsConceded ?? 0);
  const goalsPreventedText =
    player.minutes > 0
      ? `${goalsPreventedRaw >= 0 ? "+" : ""}${goalsPreventedRaw.toFixed(1)}`
      : "0.0";

  const expectedStats = isKeeper
    ? [
        {
          label: copy.dialog.expected.stats.xgc,
          value: decimal(player.expectedGoalsConceded ?? 0, 2),
          raw: xgcTotal,
          scaleMax: 55,
          info: copy.dialog.expected.info.xgc,
        },
        {
          label: copy.dialog.expected.stats.xgc90,
          value: (player.xgcPer90 ?? 0).toFixed(2),
          raw: player.xgcPer90 ?? 0,
          scaleMax: 2.2,
          info: copy.dialog.expected.info.xgc90,
        },
        {
          label: copy.dialog.expected.stats.goalsPrevented,
          value: goalsPreventedText,
          raw: Math.max(0, goalsPreventedRaw + 5),
          scaleMax: 15,
          info: copy.dialog.expected.info.goalsPrevented,
        },
        {
          label: copy.dialog.expected.stats.penaltiesSaved,
          value: String(player.penaltiesSaved ?? 0),
          raw: player.penaltiesSaved ?? 0,
          scaleMax: 4,
          info: copy.dialog.expected.info.penaltiesSaved,
        },
      ]
    : isDefender
      ? [
          {
            label: copy.dialog.expected.stats.xg,
            value: decimal(player.expectedGoals, 2),
            raw: player.expectedGoals ?? 0,
            scaleMax: 8,
            info: copy.dialog.expected.info.xg,
          },
          {
            label: copy.dialog.expected.stats.xa,
            value: decimal(player.expectedAssists, 2),
            raw: player.expectedAssists ?? 0,
            scaleMax: 8,
            info: copy.dialog.expected.info.xa,
          },
          {
            label: copy.dialog.expected.stats.xgi,
            value: decimal(player.expectedGoalInvolvements, 2),
            raw: player.expectedGoalInvolvements ?? 0,
            scaleMax: 12,
            info: copy.dialog.expected.info.xgi,
          },
          {
            label: copy.dialog.expected.stats.xgi90,
            value: (player.xgiPer90 ?? 0).toFixed(2),
            raw: player.xgiPer90 ?? 0,
            scaleMax: 0.65,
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
            label: copy.dialog.expected.stats.xgc90,
            value: (player.xgcPer90 ?? 0).toFixed(2),
            raw: player.xgcPer90 ?? 0,
            scaleMax: 2.2,
            info: copy.dialog.expected.info.xgc90,
          },
        ]
      : [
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
            label: copy.dialog.expected.stats.xgi,
            value: decimal(player.expectedGoalInvolvements, 2),
            raw: player.expectedGoalInvolvements ?? 0,
            scaleMax: 20,
            info: copy.dialog.expected.info.xgi,
          },
          {
            label: copy.dialog.expected.stats.xg90,
            value: (player.xgPer90 ?? 0).toFixed(2),
            raw: player.xgPer90 ?? 0,
            scaleMax: 0.9,
            info: copy.dialog.expected.info.xg90,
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
        ];

  const currentPlayerId = player.id;
  const playerOpenMap = openMatchesByPlayer[currentPlayerId];

  function isMatchOpen(matchKey: string, index: number): boolean {
    if (playerOpenMap && matchKey in playerOpenMap) {
      return Boolean(playerOpenMap[matchKey]);
    }
    return index === 0;
  }

  function toggleMatchOpen(matchKey: string, currentlyOpen: boolean): void {
    setOpenMatchesByPlayer((prev) => ({
      ...prev,
      [currentPlayerId]: {
        ...(prev[currentPlayerId] ?? {}),
        [matchKey]: !currentlyOpen,
      },
    }));
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100dvh-var(--dialog-inset))] grid-cols-1 flex-col gap-0 overflow-x-hidden overflow-y-hidden rounded-3xl p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:m-0 max-sm:max-h-[92dvh] max-sm:max-w-none max-sm:rounded-t-3xl max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 sm:max-w-[var(--players-dialog-width)]"
      >
        {/* Parallel Broadcast Studio Header (2-row responsive grid on Mobile, parallel stack on Desktop) */}
        <header className="bg-pitch-card relative shrink-0 px-3.5 py-3.5 text-white sm:px-6 sm:py-5">
          <DialogClose className="absolute end-3.5 top-3.5 z-10 inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-white/10 text-white/85 transition-colors hover:bg-white/20 hover:text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:end-5 sm:top-5 sm:size-10">
            <X aria-hidden="true" className="size-4" />
            <span className="sr-only">{dictionary.common.close}</span>
          </DialogClose>

          <div className="grid grid-cols-[var(--players-dossier-photo-w)_minmax(0,1fr)] gap-x-3 gap-y-3 sm:grid-cols-[var(--players-dossier-photo-w-sm)_minmax(0,1fr)] sm:gap-x-5 sm:gap-y-3">
            {/* Full-Height Zoomed Player Kit Portrait */}
            <div className="compare-slot-glow-a relative min-h-[var(--players-dossier-photo-min-h)] w-full self-stretch overflow-hidden rounded-2xl border border-white/14 sm:row-span-2 sm:min-h-[var(--players-dossier-photo-min-h-sm)]">
              <PlayerImage
                code={player.code}
                alt=""
                size={500}
                className="compare-slot-portrait-zoom size-full object-cover object-top"
              />
            </div>

            {/* Parallel Aligned Identity & 4 KPIs */}
            <div className="flex min-w-0 flex-col justify-between gap-2.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 pe-10 sm:pe-12">
                  <PositionBadge
                    positionId={player.position.id}
                    label={player.position.shortName}
                    locale={locale}
                  />
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-bold text-white/95">
                    <TeamBadge
                      code={player.team.code}
                      shortName={player.team.shortName}
                      className="size-4 shrink-0"
                    />
                    <span dir="ltr" className="truncate">
                      {teamName}
                    </span>
                  </span>
                  {inSquad ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-pitch/45 bg-pitch/18 px-2 py-0.5 text-chart-axis font-bold text-pitch">
                      <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full bg-pitch"
                      />
                      <span>{copy.tags.inSquad}</span>
                    </span>
                  ) : null}
                </div>

                <DialogTitle className="mt-1.5 truncate text-start font-sans text-xl font-extrabold leading-tight text-white sm:text-3xl">
                  <bdi dir="ltr">{playerName}</bdi>
                </DialogTitle>

                <DialogDescription className="sr-only">
                  {[teamName, price, owned].join(" · ")}
                </DialogDescription>
              </div>

              {/* Uniform Parallel 4-KPI Strip (Points · Price · Next GW xPts · Own %) */}
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2">
                <HeaderKpiBox
                  label={copy.dialog.header.points}
                  value={String(player.totalPoints)}
                  highlight
                />
                <HeaderKpiBox
                  label={copy.dialog.header.price}
                  value={price}
                />
                <HeaderKpiBox
                  label={xPtsLabel}
                  value={xPtsValue}
                  accentSky={xPtsNumeric >= 5}
                  infoNode={
                    <XptsBreakdownInfo
                      breakdown={xPtsData}
                      isKeeper={isKeeper}
                      isForward={isForward}
                      copy={copy.dialog.xpts}
                      infoAriaLabel={format(copy.dialog.expected.infoLabel, {
                        stat: xPtsLabel,
                      })}
                      onDark
                    />
                  }
                />
                <HeaderKpiBox
                  label={copy.dialog.header.ownership}
                  value={owned}
                />
              </div>
            </div>

            {/* Full-Width 2-Column Mobile Action Bar / Inline Desktop Actions */}
            <div className="col-span-2 grid min-w-0 grid-cols-2 gap-2 sm:col-span-1 sm:flex sm:items-center sm:gap-2.5">
              <button
                type="button"
                onClick={() => onFindReplacements(player)}
                className="inline-flex min-h-10 min-w-0 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-pitch/40 bg-pitch/15 px-2.5 py-1.5 text-xs font-extrabold text-white transition-all hover:bg-pitch/25 active:scale-98 outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:min-h-9 sm:w-auto sm:px-4"
              >
                <ArrowLeftRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-pitch sm:size-4"
                />
                <span className="truncate">
                  {copy.replacement.sellFromDossier}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onComparePlayer(player.id);
                  onClose();
                }}
                className="inline-flex min-h-10 min-w-0 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-sky-bright/40 bg-sky-bright/15 px-2.5 py-1.5 text-xs font-extrabold text-sky-bright transition-all hover:bg-sky-bright/25 active:scale-98 outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:min-h-9 sm:w-auto sm:px-4"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-sky-bright sm:size-4"
                >
                  <polygon
                    points="12,2.2 20.5,7.1 20.5,16.9 12,21.8 3.5,16.9 3.5,7.1"
                    stroke="currentColor"
                    strokeOpacity={0.45}
                    strokeWidth={1.6}
                    strokeLinejoin="round"
                  />
                  <polygon
                    points="12,4.8 18.4,8.6 16.8,15.9 12,18.4 6.2,15.3 7.3,8.3"
                    fill="currentColor"
                    fillOpacity={0.28}
                    stroke="currentColor"
                    strokeWidth={1.85}
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="truncate">
                  {copy.compare.compareFromDossier}
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Prominent Bilingual Availability & Injury Banner (Always Visible When Flagged) */}
        {parsedInjury ? (
          <div
            className={cn(
              "shrink-0 border-b px-4 py-2.5 sm:px-6 sm:py-3",
              parsedInjury.severity === "doubt"
                ? "border-gold-strong/25 bg-gold-soft/75"
                : "border-danger/25 bg-danger/8"
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-0.5 text-xs font-extrabold whitespace-nowrap",
                    parsedInjury.severity === "doubt"
                      ? "bg-gold text-navy"
                      : "bg-danger text-white"
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-1.5 rounded-full",
                      parsedInjury.severity === "doubt" ? "bg-navy" : "bg-white"
                    )}
                  />
                  <span>{parsedInjury.statusLabel}</span>
                </span>

                <span className="text-xs font-extrabold text-navy sm:text-sm">
                  {parsedInjury.reasonText}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {parsedInjury.chanceText ? (
                  <span
                    className={cn(
                      "rounded-md border px-2 py-0.5 text-chart-axis font-extrabold tabular-nums whitespace-nowrap",
                      parsedInjury.severity === "doubt"
                        ? "border-gold-strong/30 bg-white/85 text-gold-strong"
                        : "border-danger/30 bg-white/90 text-danger"
                    )}
                  >
                    {parsedInjury.chanceText}
                  </span>
                ) : null}

                {parsedInjury.returnText ? (
                  <span className="rounded-md border border-border bg-white/90 px-2 py-0.5 text-chart-axis font-bold text-navy whitespace-nowrap">
                    {parsedInjury.returnText}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Zero-Scroll Full-Width 3-Tab Analytical Body */}
        <TabsPrimitive.Root
          defaultValue="stats"
          dir={dirFor(locale)}
          className="flex min-h-0 flex-1 flex-col bg-card"
        >
          <TabsPrimitive.List className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-border bg-muted/45 px-3.5 py-2 sm:px-6">
            {TAB_KEYS.map((tab) => (
              <TabsPrimitive.Trigger
                key={tab}
                value={tab}
                className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center rounded-xl px-2 py-1.5 text-xs font-extrabold whitespace-nowrap text-muted-foreground transition-all hover:text-navy outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=active]:bg-navy data-[state=active]:text-white data-[state=active]:shadow-2xs sm:text-sm"
              >
                {copy.dialog.tabs[tab]}
              </TabsPrimitive.Trigger>
            ))}
          </TabsPrimitive.List>

          {/* Tab 1: Decision Metrics (xPts) + Position-Aware Season Stats + Underlying */}
          <TabsPrimitive.Content
            value="stats"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-4 sm:gap-5">
              {/* Top 2 Decision Cards: Points / Match + Detailed GW Transfers (Net + In/Out) */}
              <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                <PulseTile
                  label={copy.dialog.overview.stats.pointsPerGame}
                  value={decimal(player.pointsPerGame, 1)}
                />
                <TransfersPulseTile
                  label={transfersLabel}
                  netValue={netCompact}
                  net={net}
                  inLabel={transfersInCompact}
                  outLabel={transfersOutCompact}
                />
              </div>

              {/* Set-Piece Duties Strip (Championship Gold Pills) */}
              {setPiecePills.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-strong/25 bg-gold-soft/50 px-3.5 py-2.5">
                  <span className="text-xs font-extrabold text-navy sm:text-sm">
                    {copy.dialog.overview.setPiecesTitle}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {setPiecePills.map((pill) => (
                      <span
                        key={pill}
                        className="rounded-md border border-gold-strong/30 bg-white px-2 py-0.5 text-chart-axis font-extrabold text-gold-strong"
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Position-Tailored Season Performance (4x2 Symmetrical Grid) */}
              <section className="flex flex-col gap-2.5">
                <h3 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                  {copy.dialog.overview.seasonTitle}
                </h3>

                <dl className="grid grid-cols-1 gap-x-8 rounded-2xl border border-border bg-muted/20 px-4 py-1 sm:grid-cols-2">
                  {seasonStats.map((stat) => (
                    <div
                      key={stat.label}
                      className="flex items-center justify-between gap-3 border-b border-border/70 py-2.5 last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0"
                    >
                      <dt className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground sm:text-sm">
                        {stat.kind === "text" && stat.icon === "goal" ? (
                          <GoalStatIcon />
                        ) : stat.kind === "text" && stat.icon === "assist" ? (
                          <AssistStatIcon />
                        ) : stat.kind === "text" && stat.icon === "cs" ? (
                          <CleanSheetStatIcon />
                        ) : null}
                        <span>{stat.label}</span>
                      </dt>

                      {stat.kind === "cards" ? (
                        <dd className="inline-flex items-center gap-2.5 font-heading text-base font-extrabold tabular-nums text-navy">
                          <span className="inline-flex items-center gap-1">
                            <span
                              aria-hidden="true"
                              className="inline-block h-[var(--card-discipline-h)] w-[var(--card-discipline-w)] rounded-xs bg-gold shadow-2xs"
                            />
                            <bdi dir="ltr">{stat.yellow}</bdi>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span
                              aria-hidden="true"
                              className="inline-block h-[var(--card-discipline-h)] w-[var(--card-discipline-w)] rounded-xs bg-danger shadow-2xs"
                            />
                            <bdi dir="ltr">{stat.red}</bdi>
                          </span>
                        </dd>
                      ) : stat.kind === "defcon" ? (
                        <dd className="inline-flex items-center gap-1.5 tabular-nums">
                          {stat.earnedPts !== null ? (
                            <span
                              className={cn(
                                "rounded-md border px-1.5 py-0.5 text-chart-axis font-extrabold whitespace-nowrap",
                                stat.earnedPts > 0
                                  ? "border-pitch-strong/30 bg-pitch-soft text-pitch-strong"
                                  : "border-border bg-muted text-muted-foreground"
                              )}
                            >
                              <bdi>
                                {stat.earnedPts > 0
                                  ? format(
                                      copy.dialog.overview.stats
                                        .defconEarnedPts,
                                      { pts: stat.earnedPts }
                                    )
                                  : copy.dialog.overview.stats.defconZeroPts}
                              </bdi>
                            </span>
                          ) : null}
                          <span className="font-heading text-base font-extrabold text-navy">
                            <bdi dir="ltr">{stat.total}</bdi>
                          </span>
                        </dd>
                      ) : stat.highlightPitch ? (
                        <dd className="rounded-md border border-pitch-strong/30 bg-pitch-soft px-2 py-0.5 font-heading text-sm font-extrabold tabular-nums text-pitch-strong sm:text-base">
                          <bdi dir="ltr">{stat.value}</bdi>
                        </dd>
                      ) : (
                        <dd className="font-heading text-base font-extrabold tabular-nums text-navy">
                          <bdi dir="ltr">{stat.value}</bdi>
                        </dd>
                      )}
                    </div>
                  ))}
                </dl>
              </section>

              {/* Underlying & DEFCON / Goalkeeper Impact Bars */}
              <section className="flex flex-col gap-2.5">
                <h3 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                  {isKeeper
                    ? copy.dialog.expected.keeperTitle
                    : copy.dialog.expected.title}
                </h3>

                <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
                  {expectedStats.map((stat) => {
                    const pct = Math.min(
                      100,
                      Math.max(5, Math.round((stat.raw / stat.scaleMax) * 100))
                    );
                    return (
                      <div
                        key={stat.label}
                        className="flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3"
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
                          <dd className="font-heading text-lg font-extrabold tabular-nums text-navy sm:text-xl">
                            <bdi dir="ltr">{stat.value}</bdi>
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

                <p className="text-chart-axis text-muted-foreground sm:text-xs">
                  {copy.dialog.expected.seasonTotals}
                </p>
              </section>
            </div>
          </TabsPrimitive.Content>

          {/* Tab 2: Upcoming Fixtures (Non-Wrapping + Date/Time + Expandable Collapse Menu) */}
          <TabsPrimitive.Content
            value="fixtures"
            className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"
          >
            <div className="flex flex-col gap-3">
              <h3 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                {copy.dialog.fixtures.title}
              </h3>

              {visibleFixtures.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {copy.dialog.fixtures.empty}
                </p>
              ) : (
                <>
                  <ul className="flex flex-col gap-2">
                    {visibleFixtures.map((fixture) => {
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
                          className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/25 px-3 py-2.5 sm:px-4"
                        >
                          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                            <span className="shrink-0 rounded-lg bg-navy/8 px-2 py-1 text-chart-axis font-extrabold text-navy tabular-nums sm:text-xs">
                              {format(copy.dialog.fixtures.gameweek, {
                                gw: fixture.gameweekId,
                              })}
                            </span>

                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <TeamBadge
                                  code={fixture.opponent.code}
                                  shortName={fixture.opponent.shortName}
                                  className="size-4.5 shrink-0 sm:size-5"
                                />
                                <span
                                  dir="ltr"
                                  className="truncate text-xs font-extrabold text-navy sm:text-sm"
                                >
                                  {oppFull}
                                </span>
                                <span className="shrink-0 text-chart-axis font-bold text-muted-foreground">
                                  ({fixture.isHome
                                    ? copy.fixtures.homeShort
                                    : copy.fixtures.awayShort})
                                </span>
                              </div>

                              <p className="mt-0.5 text-chart-axis font-medium text-muted-foreground tabular-nums">
                                {fixture.kickoffTime ? (
                                  <LocalTime
                                    iso={fixture.kickoffTime}
                                    locale={locale}
                                    variant="fixtureKickoff"
                                  />
                                ) : (
                                  dictionary.fixtures.tbc
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="shrink-0">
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
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {extraFixturesCount > 0 ? (
                    <button
                      type="button"
                      aria-expanded={expandedFixtures}
                      onClick={() =>
                        setExpandedFixturesId((prev) =>
                          prev === player.id ? null : player.id
                        )
                      }
                      className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-border bg-muted/40 px-4 py-2 text-xs font-extrabold text-sky-strong transition-colors hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <span>
                        {expandedFixtures
                          ? copy.dialog.fixtures.fewerFixtures
                          : format(copy.dialog.fixtures.moreFixtures, {
                              count: extraFixturesCount,
                            })}
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0 transition-transform duration-200",
                          expandedFixtures && "rotate-180"
                        )}
                      />
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </TabsPrimitive.Content>

          {/* Tab 3: Collapsible GW Match Log + Detailed Official FPL Points Receipt */}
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
            ) : playedHistoryRows.length === 0 ? (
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
                <h3 className="font-sans text-xs font-extrabold text-navy sm:text-sm">
                  {copy.dialog.history.title}
                </h3>

                <ul className="flex flex-col gap-2">
                  {playedHistoryRows.map((item, idx) => {
                    const matchKey = `${item.gameweekId}-${item.fixtureId}`;
                    const isOpen = isMatchOpen(matchKey, idx);
                    const oppFull = clubDisplayName(
                      {
                        name: item.opponent.shortName,
                        shortName: item.opponent.shortName,
                      },
                      "en",
                      enDictionary
                    );

                    const hasScore =
                      typeof item.homeScore === "number" &&
                      typeof item.awayScore === "number";

                    const receiptLines = buildMatchPointsReceipt(
                      item,
                      posId,
                      copy
                    );

                    const optaPills: Array<{ label: string; value: string }> =
                      [];
                    if (item.minutes > 0) {
                      if (!isKeeper && item.expectedGoals !== null) {
                        optaPills.push({
                          label: copy.dialog.history.short.xg,
                          value: item.expectedGoals.toFixed(2),
                        });
                      }
                      if (!isKeeper && item.expectedAssists !== null) {
                        optaPills.push({
                          label: copy.dialog.history.short.xa,
                          value: item.expectedAssists.toFixed(2),
                        });
                      }
                      const defThreshold = posId === 2 ? 10 : 12;
                      if (
                        !isKeeper &&
                        (item.defcon ?? 0) > 0 &&
                        (item.defcon ?? 0) < defThreshold
                      ) {
                        optaPills.push({
                          label: copy.dialog.history.short.defcon,
                          value: String(item.defcon),
                        });
                      }
                      if (isKeeper && (item.saves ?? 0) > 0 && (item.saves ?? 0) < 3) {
                        optaPills.push({
                          label: copy.dialog.history.short.saves,
                          value: String(item.saves),
                        });
                      }
                      if (item.bonus === 0) {
                        optaPills.push({
                          label: copy.dialog.history.short.bps,
                          value: String(item.bps),
                        });
                      }
                    }

                    return (
                      <li
                        key={matchKey}
                        className={cn(
                          "overflow-hidden rounded-xl border transition-colors",
                          isOpen
                            ? "border-sky-strong/30 bg-card shadow-2xs"
                            : "border-border bg-muted/20 hover:bg-muted/35"
                        )}
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggleMatchOpen(matchKey, isOpen)}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:px-4"
                        >
                          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                            <span className="shrink-0 rounded-md bg-navy/8 px-2 py-0.5 text-chart-axis font-extrabold text-navy tabular-nums">
                              {format(copy.dialog.fixtures.gameweek, {
                                gw: item.gameweekId,
                              })}
                            </span>

                            <TeamBadge
                              code={item.opponent.code}
                              shortName={item.opponent.shortName}
                              className="size-4 shrink-0 sm:size-4.5"
                            />

                            {/* 3-letter club code on Mobile (zero clipping), full name on Desktop */}
                            <span
                              dir="ltr"
                              className="shrink-0 text-xs font-extrabold text-navy sm:hidden"
                            >
                              {item.opponent.shortName}
                            </span>
                            <span
                              dir="ltr"
                              className="hidden truncate text-sm font-extrabold text-navy sm:inline"
                            >
                              {oppFull}
                            </span>

                            <span className="shrink-0 text-chart-axis font-bold text-muted-foreground">
                              ({item.isHome
                                ? copy.fixtures.homeShort
                                : copy.fixtures.awayShort})
                            </span>

                            {hasScore ? (
                              <span className="shrink-0 rounded-md border border-border bg-white px-1.5 py-0.5 font-heading text-xs font-extrabold tabular-nums text-navy">
                                <bdi dir="ltr">
                                  {item.homeScore} - {item.awayScore}
                                </bdi>
                              </span>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-chart-axis font-bold text-muted-foreground tabular-nums">
                              <bdi>
                                {format(copy.dialog.history.minutes, {
                                  value: item.minutes,
                                })}
                              </bdi>
                            </span>

                            <span
                              className={cn(
                                "rounded-lg px-2.5 py-0.5 font-heading text-xs font-extrabold whitespace-nowrap tabular-nums sm:text-sm",
                                item.points >= 10
                                  ? "bg-pitch text-navy shadow-2xs"
                                  : item.points >= 6
                                    ? "border border-pitch-strong/25 bg-pitch-soft text-pitch-strong"
                                    : item.points > 0
                                      ? "bg-navy text-white"
                                      : item.points < 0
                                        ? "border border-danger/30 bg-danger/10 text-danger"
                                        : "border border-border bg-muted text-muted-foreground"
                              )}
                            >
                              <bdi>
                                {format(copy.dialog.history.points, {
                                  value: item.points,
                                })}
                              </bdi>
                            </span>

                            <ChevronDown
                              aria-hidden="true"
                              className={cn(
                                "size-4 shrink-0 text-muted-foreground transition-transform duration-200",
                                isOpen && "rotate-180 text-navy"
                              )}
                            />
                          </div>
                        </button>

                        {/* Smooth Collapsible Official FPL Points Receipt */}
                        <div
                          data-state={isOpen ? "open" : "closed"}
                          className="fixture-accordion"
                        >
                          <div className="fixture-accordion-inner">
                            <div className="border-t border-border/70 bg-muted/15 px-3 py-2.5 sm:px-4 sm:py-3">
                              {receiptLines.length === 0 ? (
                                <p className="text-xs font-medium text-muted-foreground">
                                  {copy.dialog.history.didNotPlay}
                                </p>
                              ) : (
                                <div className="flex flex-col gap-2">
                                  {/* Event-by-Event Official Points Breakdown */}
                                  <div className="divide-y divide-border/60 rounded-lg border border-border bg-white px-3 py-0.5">
                                    {receiptLines.map((line) => {
                                      const sign = line.points > 0 ? "+" : "";
                                      return (
                                        <div
                                          key={line.key}
                                          className="flex items-center justify-between gap-2 py-1.5 text-xs"
                                        >
                                          <div className="flex min-w-0 items-center gap-2">
                                            <span className="font-semibold text-navy">
                                              {line.label}
                                            </span>
                                            <span className="rounded-md bg-muted px-1.5 py-0.5 text-chart-axis font-bold text-muted-foreground tabular-nums">
                                              <bdi dir="ltr">
                                                {line.statValue}
                                              </bdi>
                                            </span>
                                          </div>

                                          <span
                                            className={cn(
                                              "shrink-0 font-heading text-sm font-extrabold tabular-nums",
                                              line.points > 0
                                                ? "text-pitch-strong"
                                                : line.points < 0
                                                  ? "text-danger"
                                                  : "text-muted-foreground"
                                            )}
                                          >
                                            <bdi>
                                              {format(
                                                copy.dialog.history.receipt
                                                  .ptsSigned,
                                                {
                                                  sign,
                                                  pts: line.points,
                                                }
                                              )}
                                            </bdi>
                                          </span>
                                        </div>
                                      );
                                    })}

                                    {/* Final Summed Total Row */}
                                    <div className="flex items-center justify-between gap-2 bg-muted/20 py-2 font-extrabold">
                                      <span className="text-xs text-navy">
                                        {copy.dialog.history.receipt.totalRow}
                                      </span>
                                      <span
                                        className={cn(
                                          "font-heading text-sm tabular-nums",
                                          item.points >= 6
                                            ? "text-pitch-strong"
                                            : item.points < 0
                                              ? "text-danger"
                                              : "text-navy"
                                        )}
                                      >
                                        <bdi>
                                          {format(copy.dialog.history.points, {
                                            value: item.points,
                                          })}
                                        </bdi>
                                      </span>
                                    </div>
                                  </div>

                                  {/* Separated Non-Scoring Opta Context Footer */}
                                  {optaPills.length > 0 ? (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                      <span className="text-chip-gw font-bold text-muted-foreground">
                                        {
                                          copy.dialog.history.receipt
                                            .underlyingLabel
                                        }
                                      </span>
                                      {optaPills.map((pill) => (
                                        <span
                                          key={pill.label}
                                          className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-2 py-0.5 text-chip-gw font-semibold text-muted-foreground"
                                        >
                                          <span>{pill.label}</span>
                                          <bdi
                                            dir="ltr"
                                            className="font-heading font-extrabold text-navy tabular-nums"
                                          >
                                            {pill.value}
                                          </bdi>
                                        </span>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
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
