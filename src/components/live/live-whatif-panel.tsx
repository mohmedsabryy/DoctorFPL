"use client";

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";
import {
  ArrowRight,
  ChevronRight,
  RotateCcw,
  Search,
  X,
  Zap,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { TeamBadge } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsDesktop } from "@/hooks/use-media-query";
import type { Locale } from "@/i18n/config";
import { format, getDictionary, type Dictionary } from "@/i18n/dictionaries";
import {
  lookupWhatIfCurveRank,
  type LivePlayerMeta,
  type LiveSquadSlot,
} from "@/lib/live-scoring";
import type {
  LiveManagerDashboardData,
  WhatIfPlayerLiveStats,
} from "@/server/services/live-rank";
import { cn } from "@/lib/utils";
import {
  fetchWhatIfCatalogCached,
  getCachedWhatIfCatalog,
  type WhatIfCatalogClientData,
} from "./live-client-cache";
import { formatCompactRankSymbol, formatPointsText } from "./live-format";
import { LivePitchView, type WhatIfPitchOverride } from "./live-pitch-view";
import {
  WhatIfEventIcon,
  type WhatIfEventIconKind,
} from "./whatif-event-icons";

const numFmt = new Intl.NumberFormat("en-US");

type WhatIfEventId =
  | "goal"
  | "assist"
  | "cs"
  | "bonus"
  | "defcon"
  | "saves"
  | "pen_save"
  | "mins60"
  | "yc"
  | "rc"
  | "conc"
  | "og"
  | "pen_miss"
  | "lose_cs"
  | "cancel_goal"
  | "cancel_ast"
  | "lose_bonus"
  | "cancel_defcon"
  | "cancel_pen_save"
  | "lose_saves"
  | "cancel_yc"
  | "cancel_rc"
  | "cancel_og"
  | "cancel_pm"
  | "cancel_conc";

type WhatIfEventSpec = {
  id: WhatIfEventId;
  label: string;
  step: number;
  max: number;
  icon: WhatIfEventIconKind;
  cancelled?: boolean;
  tone: "positive" | "negative" | "gold";
};

type PlayerEventMap = Partial<Record<WhatIfEventId, number>>;

const OPPOSITE_EVENT: Partial<Record<WhatIfEventId, WhatIfEventId>> = {
  bonus: "lose_bonus",
  lose_bonus: "bonus",
  goal: "cancel_goal",
  cancel_goal: "goal",
  assist: "cancel_ast",
  cancel_ast: "assist",
  saves: "lose_saves",
  lose_saves: "saves",
  pen_save: "cancel_pen_save",
  cancel_pen_save: "pen_save",
  conc: "cancel_conc",
  cancel_conc: "conc",
  og: "cancel_og",
  cancel_og: "og",
  pen_miss: "cancel_pm",
  cancel_pm: "pen_miss",
};

const EMPTY_EVENT_MAP: PlayerEventMap = {};
const EMPTY_PLAYERS: LivePlayerMeta[] = [];

const EMPTY_LIVE_STATS: WhatIfPlayerLiveStats = {
  pts: 0,
  mins: 0,
  g: 0,
  a: 0,
  cs: 0,
  gc: 0,
  sv: 0,
  def: 0,
  bon: 0,
  yc: 0,
  rc: 0,
  og: 0,
  ps: 0,
  pm: 0,
  fc: 1,
  fin: false,
  started: false,
};

function goalPointsForPosition(positionId: number): number {
  if (positionId === 1) return 10;
  if (positionId === 2) return 6;
  if (positionId === 3) return 5;
  return 4;
}

function cleanSheetPointsForPosition(positionId: number): number {
  if (positionId <= 2) return 4;
  if (positionId === 3) return 1;
  return 0;
}

function buildPlayerEventCatalog(
  player: LivePlayerMeta,
  stats: WhatIfPlayerLiveStats,
  copy: Dictionary["live"]
): {
  positive: WhatIfEventSpec[];
  undoReal: WhatIfEventSpec[];
  negative: WhatIfEventSpec[];
  byId: Partial<Record<WhatIfEventId, WhatIfEventSpec>>;
} {
  const pos = player.positionId;
  const fc = Math.max(1, stats.fc);
  const goalPts = goalPointsForPosition(pos);
  const csPts = cleanSheetPointsForPosition(pos);

  const positive: WhatIfEventSpec[] = [];
  const undoReal: WhatIfEventSpec[] = [];
  const negative: WhatIfEventSpec[] = [];

  // 1. Positive / Add Events (strictly gated by position & real GW headroom)
  if (csPts > 0 && stats.cs < fc) {
    positive.push({
      id: "cs",
      label: copy.whatIfEvtCs,
      step: csPts,
      max: fc - stats.cs,
      icon: "cs",
      tone: "positive",
    });
  }

  positive.push({
    id: "goal",
    label: copy.whatIfEvtGoal,
    step: goalPts,
    max: 5,
    icon: "goal",
    tone: "positive",
  });

  positive.push({
    id: "assist",
    label: copy.whatIfEvtAssist,
    step: 3,
    max: 5,
    icon: "assist",
    tone: "positive",
  });

  if (pos !== 1 && stats.def < fc) {
    positive.push({
      id: "defcon",
      label: copy.whatIfEvtDefcon,
      step: 2,
      max: fc - stats.def,
      icon: "defcon",
      tone: "positive",
    });
  }

  if (pos === 1) {
    positive.push({
      id: "saves",
      label: copy.whatIfEvtSaves,
      step: 1,
      max: 4,
      icon: "saves",
      tone: "positive",
    });
    positive.push({
      id: "pen_save",
      label: copy.whatIfEvtPenSave,
      step: 5,
      max: 2,
      icon: "pen_save",
      tone: "positive",
    });
  }

  const maxBonusTotal = 3 * fc;
  if (stats.bon < maxBonusTotal) {
    positive.push({
      id: "bonus",
      label: copy.whatIfEvtBonus,
      step: 1,
      max: maxBonusTotal - stats.bon,
      icon: "bonus",
      tone: "gold",
    });
  }

  if (stats.mins < 60) {
    positive.push({
      id: "mins60",
      label: copy.whatIfEvtMins60,
      step: stats.mins === 0 ? 2 : 1,
      max: 1,
      icon: "mins60",
      tone: "positive",
    });
  }

  // 2. Undo Real GW Events (ONLY events that actually happened for this player!)
  if (csPts > 0 && stats.cs > 0) {
    undoReal.push({
      id: "lose_cs",
      label: copy.whatIfEvtLoseCs,
      step: -csPts,
      max: stats.cs,
      icon: "cs",
      cancelled: true,
      tone: "negative",
    });
  }
  if (stats.g > 0) {
    undoReal.push({
      id: "cancel_goal",
      label: copy.whatIfEvtCancelGoal,
      step: -goalPts,
      max: stats.g,
      icon: "goal",
      cancelled: true,
      tone: "negative",
    });
  }
  if (stats.a > 0) {
    undoReal.push({
      id: "cancel_ast",
      label: copy.whatIfEvtCancelAssist,
      step: -3,
      max: stats.a,
      icon: "assist",
      cancelled: true,
      tone: "negative",
    });
  }
  if (stats.bon > 0) {
    undoReal.push({
      id: "lose_bonus",
      label: copy.whatIfEvtLoseBonus,
      step: -1,
      max: stats.bon,
      icon: "bonus",
      cancelled: true,
      tone: "negative",
    });
  }
  if (pos !== 1 && stats.def > 0) {
    undoReal.push({
      id: "cancel_defcon",
      label: copy.whatIfEvtCancelDefcon,
      step: -2,
      max: stats.def,
      icon: "defcon",
      cancelled: true,
      tone: "negative",
    });
  }
  if (pos === 1 && stats.ps > 0) {
    undoReal.push({
      id: "cancel_pen_save",
      label: copy.whatIfEvtCancelPenSave,
      step: -5,
      max: stats.ps,
      icon: "pen_save",
      cancelled: true,
      tone: "negative",
    });
  }
  const realSavePts = Math.floor(stats.sv / 3);
  if (pos === 1 && realSavePts > 0) {
    undoReal.push({
      id: "lose_saves",
      label: copy.whatIfEvtLoseSaves,
      step: -1,
      max: realSavePts,
      icon: "saves",
      cancelled: true,
      tone: "negative",
    });
  }
  if (stats.yc > 0) {
    undoReal.push({
      id: "cancel_yc",
      label: copy.whatIfEvtCancelYellow,
      step: 1,
      max: stats.yc,
      icon: "yc",
      cancelled: true,
      tone: "positive",
    });
  }
  if (stats.rc > 0) {
    undoReal.push({
      id: "cancel_rc",
      label: copy.whatIfEvtCancelRed,
      step: 3,
      max: stats.rc,
      icon: "rc",
      cancelled: true,
      tone: "positive",
    });
  }
  if (stats.og > 0) {
    undoReal.push({
      id: "cancel_og",
      label: copy.whatIfEvtCancelOwnGoal,
      step: 2,
      max: stats.og,
      icon: "og",
      cancelled: true,
      tone: "positive",
    });
  }
  if (stats.pm > 0) {
    undoReal.push({
      id: "cancel_pm",
      label: copy.whatIfEvtCancelPenMiss,
      step: 2,
      max: stats.pm,
      icon: "pen_miss",
      cancelled: true,
      tone: "positive",
    });
  }
  const realConcPenalties = Math.floor(stats.gc / 2);
  if (pos <= 2 && realConcPenalties > 0) {
    undoReal.push({
      id: "cancel_conc",
      label: copy.whatIfEvtCancelConcede,
      step: 1,
      max: realConcPenalties,
      icon: "conc",
      cancelled: true,
      tone: "positive",
    });
  }

  // 3. Cards & Negative Match Events (gated so player can't double-yellow / double-red)
  if (stats.yc < fc && stats.rc < fc) {
    negative.push({
      id: "yc",
      label: copy.whatIfEvtCard,
      step: -1,
      max: fc - stats.yc,
      icon: "yc",
      tone: "gold",
    });
  }
  if (stats.rc < fc) {
    negative.push({
      id: "rc",
      label: copy.whatIfEvtRedCard,
      step: -3,
      max: fc - stats.rc,
      icon: "rc",
      tone: "negative",
    });
  }
  if (pos <= 2) {
    negative.push({
      id: "conc",
      label: copy.whatIfEvtConcede,
      step: -1,
      max: 4,
      icon: "conc",
      tone: "negative",
    });
  }
  negative.push({
    id: "og",
    label: copy.whatIfEvtOwnGoal,
    step: -2,
    max: 2,
    icon: "og",
    tone: "negative",
  });
  negative.push({
    id: "pen_miss",
    label: copy.whatIfEvtPenMiss,
    step: -2,
    max: 2,
    icon: "pen_miss",
    tone: "negative",
  });

  const byId: Partial<Record<WhatIfEventId, WhatIfEventSpec>> = {};
  for (const spec of [...positive, ...undoReal, ...negative]) {
    byId[spec.id] = spec;
  }

  return { positive, undoReal, negative, byId };
}

function renderWithLtrTokens(
  template: string,
  tokens: Record<string, string>
) {
  const regex = /\{(\w+)\}/g;
  const nodes: Array<string | { key: string; val: string }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(template)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(template.slice(lastIndex, match.index));
    }
    const tokenKey = match[1]!;
    nodes.push({
      key: `${tokenKey}-${match.index}`,
      val: tokens[tokenKey] ?? match[0],
    });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < template.length) {
    nodes.push(template.slice(lastIndex));
  }
  return (
    <>
      {nodes.map((node, i) =>
        typeof node === "string" ? (
          <span key={i}>{node}</span>
        ) : (
          <span key={node.key} dir="ltr" className="inline-block font-extrabold">
            {node.val}
          </span>
        )
      )}
    </>
  );
}

const EventTile = memo(function EventTile({
  spec,
  count,
  onAdd,
  onDecrement,
  removeAriaLabel,
}: {
  spec: WhatIfEventSpec;
  count: number;
  onAdd: () => void;
  onDecrement: () => void;
  removeAriaLabel: string;
}) {
  const atMax = count >= spec.max;
  const isPositive = spec.step > 0;
  const isGold = spec.tone === "gold";

  const iconBoxClass = isGold
    ? "bg-gold-soft text-navy"
    : isPositive
      ? "bg-pitch-soft text-pitch-strong"
      : "bg-danger/10 text-danger";

  const stepClass = isPositive ? "text-pitch-strong" : "text-danger";

  return (
    <div
      className={cn(
        "relative flex items-stretch overflow-hidden rounded-xl border transition-all",
        count > 0
          ? isPositive
            ? "border-pitch-strong bg-pitch-soft/35 shadow-2xs"
            : "border-danger bg-danger/8 shadow-2xs"
          : "border-slate-200 bg-white hover:border-navy/30 hover:bg-slate-50/70"
      )}
    >
      <button
        type="button"
        disabled={atMax}
        onClick={onAdd}
        className={cn(
          "flex min-w-0 flex-1 items-center justify-between gap-1.5 px-2 py-2 text-start transition-transform active:scale-[0.98]",
          atMax ? "cursor-not-allowed opacity-55" : "cursor-pointer"
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex size-7 shrink-0 items-center justify-center rounded-lg",
              iconBoxClass
            )}
          >
            <WhatIfEventIcon kind={spec.icon} cancelled={spec.cancelled} />
          </span>
          <div className="min-w-0">
            <span className="block truncate text-xs font-extrabold leading-tight text-navy">
              {spec.label}
            </span>
            {count > 0 ? (
              <span
                dir="ltr"
                className="mt-0.5 inline-block font-heading text-[length:var(--text-badge-micro)] font-black text-slate-500"
              >
                ×{count}
              </span>
            ) : null}
          </div>
        </div>

        <span
          dir="ltr"
          className={cn(
            "shrink-0 font-heading text-xs font-black tabular-nums",
            stepClass
          )}
        >
          {spec.step > 0 ? `+${spec.step}` : spec.step}
        </span>
      </button>

      {count > 0 ? (
        <button
          type="button"
          onClick={onDecrement}
          aria-label={removeAriaLabel}
          className={cn(
            "flex w-7 shrink-0 cursor-pointer items-center justify-center border-s transition-colors",
            isPositive
              ? "border-pitch-strong/20 bg-pitch-soft/60 text-pitch-strong hover:bg-danger/15 hover:text-danger"
              : "border-danger/20 bg-danger/10 text-danger hover:bg-danger hover:text-white"
          )}
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
});

export function LiveWhatIfPanel({
  data,
  locale,
}: {
  data: LiveManagerDashboardData;
  locale: Locale;
}) {
  const copy = getDictionary(locale).live;
  const isDesktop = useIsDesktop();
  const [, startTransition] = useTransition();
  const { squad, rank, fixtures } = data;

  const hasEmbeddedCatalog = data.allPlayers.length > 0;
  const [remoteCatalog, setRemoteCatalog] =
    useState<WhatIfCatalogClientData | null>(() =>
      hasEmbeddedCatalog
        ? null
        : getCachedWhatIfCatalog(data.gameweekId, data.meta.updatedAt)
    );
  const [catalogLoading, setCatalogLoading] = useState(
    !hasEmbeddedCatalog &&
      getCachedWhatIfCatalog(data.gameweekId, data.meta.updatedAt) === null
  );

  useEffect(() => {
    if (hasEmbeddedCatalog) return;
    const cached = getCachedWhatIfCatalog(data.gameweekId, data.meta.updatedAt);
    if (cached) {
      setRemoteCatalog(cached);
      setCatalogLoading(false);
      return;
    }
    let cancelled = false;
    setCatalogLoading(true);
    void fetchWhatIfCatalogCached(data.gameweekId, data.meta.updatedAt)
      .then((res) => {
        if (!cancelled && res) setRemoteCatalog(res);
      })
      .finally(() => {
        if (!cancelled) setCatalogLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hasEmbeddedCatalog, data.gameweekId, data.meta.updatedAt]);

  const allPlayers = hasEmbeddedCatalog
    ? data.allPlayers
    : (remoteCatalog?.allPlayers ?? EMPTY_PLAYERS);
  const whatIfLiveStats = hasEmbeddedCatalog
    ? data.whatIfLiveStats
    : (remoteCatalog?.whatIfLiveStats ?? data.whatIfLiveStats);

  const [workspaceMode, setWorkspaceMode] = useState<"pitch" | "threats">(
    "pitch"
  );
  const [selectedFixtureId, setSelectedFixtureId] = useState<number | "all">(
    "all"
  );
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [activePlayer, setActivePlayer] = useState<LivePlayerMeta | null>(null);

  // Per-event simulation state (enables deleting any individual event!)
  const [eventsByPlayer, setEventsByPlayer] = useState<
    Record<number, PlayerEventMap>
  >({});
  const [simCaptainId, setSimCaptainId] = useState<number | null>(null);
  const [benchSwapApplied, setBenchSwapApplied] = useState(false);
  const [simBenchBoost, setSimBenchBoost] = useState(false);
  const [simTripleCap, setSimTripleCap] = useState(false);

  const playersById = useMemo(() => {
    const map = new Map<number, LivePlayerMeta>();
    for (const p of allPlayers) {
      map.set(p.id, p);
    }
    // Guarantee squad players resolve immediately even before the remote catalog arrives
    for (const slot of [...squad.pitchStarters, ...squad.benchSlots]) {
      if (slot.player && !map.has(slot.player.id)) {
        map.set(slot.player.id, slot.player);
      }
    }
    return map;
  }, [allPlayers, squad.pitchStarters, squad.benchSlots]);

  const indexedPlayers = useMemo(
    () =>
      allPlayers.map((p) => ({
        player: p,
        searchHaystack: `${p.webName.toLowerCase()} ${p.teamShort.toLowerCase()}`,
      })),
    [allPlayers]
  );

  const handlePitchCardClick = useCallback((slot: LiveSquadSlot) => {
    if (slot.player) setActivePlayer(slot.player);
  }, []);

  const squadSlotById = useMemo(() => {
    const map = new Map<
      number,
      {
        slot: LiveSquadSlot;
        rawPoints: number;
        isBench: boolean;
        isStarter: boolean;
      }
    >();
    for (const s of squad.pitchStarters) {
      map.set(s.element, {
        slot: s,
        rawPoints: s.rawPoints,
        isBench: false,
        isStarter: true,
      });
    }
    for (const s of squad.benchSlots) {
      map.set(s.element, {
        slot: s,
        rawPoints: s.rawPoints,
        isBench: true,
        isStarter: false,
      });
    }
    return map;
  }, [squad]);

  const getLiveStats = useMemo(() => {
    return (pid: number): WhatIfPlayerLiveStats => {
      const existing = whatIfLiveStats?.[pid];
      if (existing) return existing;
      const slot = squadSlotById.get(pid)?.slot;
      if (slot) {
        return {
          ...EMPTY_LIVE_STATS,
          pts: slot.rawPoints,
          mins: slot.minutes,
          g: slot.goals,
          a: slot.assists,
          cs: slot.cleanSheet ? 1 : 0,
          sv: slot.saves,
          bon: slot.confirmedBonus + slot.provisionalBonus,
          yc: slot.yellowCards,
          rc: slot.redCards,
          fc: Math.max(1, slot.fixtures.length),
          fin: slot.allFixturesFinished,
          started: slot.fixtures.some((f) => f.started),
        };
      }
      return EMPTY_LIVE_STATS;
    };
  }, [whatIfLiveStats, squadSlotById]);

  // Compute exact total raw-point delta per player from their active event log
  const deltasByPlayer = useMemo(() => {
    const out: Record<number, number> = {};
    for (const [pidStr, eventMap] of Object.entries(eventsByPlayer)) {
      const pid = Number(pidStr);
      const player = playersById.get(pid);
      if (!player || !eventMap) continue;
      const catalog = buildPlayerEventCatalog(player, getLiveStats(pid), copy);
      let sum = 0;
      for (const [evKey, cnt] of Object.entries(eventMap)) {
        const count = cnt ?? 0;
        if (count <= 0) continue;
        const spec = catalog.byId[evKey as WhatIfEventId];
        if (spec) sum += spec.step * count;
      }
      if (sum !== 0) out[pid] = sum;
    }
    return out;
  }, [eventsByPlayer, playersById, getLiveStats, copy]);

  const effectiveSimCapId = simCaptainId ?? squad.activeCaptainId;
  const baseCapMult = squad.activeChip === "3xc" ? 3 : 2;
  const activeSimCapMult =
    simTripleCap && squad.activeChip === null ? 3 : baseCapMult;
  const canSimulateChips = squad.activeChip === null;

  const getSimMultiplier = useMemo(() => {
    return (pid: number): number => {
      const actual = squad.multiplierByElement[pid] ?? 0;
      const slotInfo = squadSlotById.get(pid);

      if (simBenchBoost && squad.activeChip === null && slotInfo?.isBench) {
        return 1;
      }

      if (benchSwapApplied && !simBenchBoost && rank.bestBenchSwap) {
        if (pid === rank.bestBenchSwap.benchPlayer.id) {
          return pid === effectiveSimCapId ? activeSimCapMult : 1;
        }
        if (
          pid === rank.bestBenchSwap.outStarter.id &&
          pid !== effectiveSimCapId
        ) {
          return 0;
        }
      }

      if (actual === 0) return 0;
      if (pid === effectiveSimCapId) return activeSimCapMult;
      if (pid === squad.activeCaptainId && effectiveSimCapId !== pid) return 1;
      return 1;
    };
  }, [
    squad.multiplierByElement,
    squad.activeChip,
    squad.activeCaptainId,
    squadSlotById,
    simBenchBoost,
    benchSwapApplied,
    rank.bestBenchSwap,
    effectiveSimCapId,
    activeSimCapMult,
  ]);

  const handleAddEvent = (
    playerId: number,
    eventId: WhatIfEventId,
    maxCount: number
  ) => {
    setEventsByPlayer((prev) => {
      const current = { ...(prev[playerId] ?? {}) };
      const opposite = OPPOSITE_EVENT[eventId];
      if (opposite && (current[opposite] ?? 0) > 0) {
        const nextOpp = (current[opposite] ?? 0) - 1;
        if (nextOpp <= 0) delete current[opposite];
        else current[opposite] = nextOpp;
      } else {
        const curCount = current[eventId] ?? 0;
        if (curCount >= maxCount) return prev;
        current[eventId] = curCount + 1;
      }
      const next = { ...prev };
      if (Object.keys(current).length === 0) {
        delete next[playerId];
      } else {
        next[playerId] = current;
      }
      return next;
    });
  };

  const handleDecrementEvent = (playerId: number, eventId: WhatIfEventId) => {
    setEventsByPlayer((prev) => {
      const current = { ...(prev[playerId] ?? {}) };
      const curCount = current[eventId] ?? 0;
      if (curCount <= 1) {
        delete current[eventId];
      } else {
        current[eventId] = curCount - 1;
      }
      const next = { ...prev };
      if (Object.keys(current).length === 0) {
        delete next[playerId];
      } else {
        next[playerId] = current;
      }
      return next;
    });
  };

  const handleRemoveEvent = (playerId: number, eventId: WhatIfEventId) => {
    setEventsByPlayer((prev) => {
      const current = { ...(prev[playerId] ?? {}) };
      delete current[eventId];
      const next = { ...prev };
      if (Object.keys(current).length === 0) {
        delete next[playerId];
      } else {
        next[playerId] = current;
      }
      return next;
    });
  };

  const handleClearPlayer = (playerId: number) => {
    setEventsByPlayer((prev) => {
      const next = { ...prev };
      delete next[playerId];
      return next;
    });
    if (simCaptainId === playerId) {
      setSimCaptainId(null);
    }
  };

  const handleResetAll = () => {
    setEventsByPlayer({});
    setSimCaptainId(null);
    setBenchSwapApplied(false);
    setSimBenchBoost(false);
    setSimTripleCap(false);
  };

  // Exact zero-drift simulation calculation
  const simResult = useMemo(() => {
    const entries = Object.entries(deltasByPlayer);
    const hasCapSwap =
      simCaptainId !== null && simCaptainId !== squad.activeCaptainId;
    const hasBb = simBenchBoost && squad.activeChip === null;
    const hasTc = simTripleCap && squad.activeChip === null;
    const hasBenchSwap =
      benchSwapApplied && !hasBb && rank.bestBenchSwap !== null;

    if (
      entries.length === 0 &&
      !hasCapSwap &&
      !hasBb &&
      !hasTc &&
      !hasBenchSwap
    ) {
      return {
        simGw: squad.netGwPoints,
        simSafety: rank.safetyScore,
        simRank: rank.postSubsRank,
        rankSwing: 0,
        gwDelta: 0,
        hasChanges: false,
      };
    }

    let userExtraPts = 0;
    for (const [pid, slotInfo] of squadSlotById.entries()) {
      const actualMult = squad.multiplierByElement[pid] ?? 0;
      const nextMult = getSimMultiplier(pid);
      if (nextMult !== actualMult) {
        userExtraPts += (nextMult - actualMult) * slotInfo.rawPoints;
      }
    }

    let fieldExtraPts = 0;
    for (const [pidStr, rawDelta] of entries) {
      const pid = Number(pidStr);
      const mult = getSimMultiplier(pid);
      const eoFrac = (rank.playerEoMap[pid]?.nearEo ?? 0) / 100;
      userExtraPts += rawDelta * mult;
      fieldExtraPts += rawDelta * eoFrac;
    }

    const effectiveScore =
      squad.liveTotalPoints + (userExtraPts - fieldExtraPts);
    const simRank = lookupWhatIfCurveRank(
      effectiveScore,
      rank.whatIfCurve,
      rank.postSubsRank
    );
    const simGw = squad.netGwPoints + userExtraPts;
    const simSafety = Math.round(rank.safetyScore + fieldExtraPts);
    const rankSwing = rank.postSubsRank - simRank;

    return {
      simGw,
      simSafety,
      simRank,
      rankSwing,
      gwDelta: userExtraPts,
      hasChanges: true,
    };
  }, [
    deltasByPlayer,
    simCaptainId,
    simBenchBoost,
    simTripleCap,
    benchSwapApplied,
    squad,
    squadSlotById,
    rank,
    getSimMultiplier,
  ]);

  // Visual overrides for the interactive 3D Pitch cards
  const pitchOverrides = useMemo(() => {
    const map: Record<number, WhatIfPitchOverride> = {};
    for (const slot of [...squad.pitchStarters, ...squad.benchSlots]) {
      const pid = slot.element;
      const actualMult = squad.multiplierByElement[pid] ?? 0;
      const simMult = getSimMultiplier(pid);
      const rawDelta = deltasByPlayer[pid] ?? 0;
      const actualContrib = slot.rawPoints * actualMult;
      const simContrib = (slot.rawPoints + rawDelta) * simMult;
      const simShown =
        simMult > 0 ? simContrib : slot.rawPoints + rawDelta;
      const ptsDelta =
        simMult !== actualMult
          ? simContrib - actualContrib
          : simMult > 0
            ? rawDelta * simMult
            : rawDelta;
      const isCapChanged =
        (pid === effectiveSimCapId && pid !== squad.activeCaptainId) ||
        (simTripleCap && pid === effectiveSimCapId);
      const isBbBoosted = simBenchBoost && !slot.isActiveScoring;

      map[pid] = {
        shownPoints: simShown,
        ptsDelta,
        effectiveMultiplier: simMult,
        isSimulated:
          rawDelta !== 0 ||
          simMult !== actualMult ||
          isCapChanged ||
          isBbBoosted,
      };
    }
    return map;
  }, [
    squad,
    deltasByPlayer,
    getSimMultiplier,
    effectiveSimCapId,
    simTripleCap,
    simBenchBoost,
  ]);

  // Strict Rank Threats list — NEVER includes any player who helps your rank!
  const threatPlayersList = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();

    const isHelpfulToMyRank = (pid: number): boolean => {
      const actualMult = squad.multiplierByElement[pid] ?? 0;
      if (actualMult <= 0) return false;
      const eo = rank.playerEoMap[pid]?.nearEo ?? 0;
      return actualMult * 100 >= eo;
    };

    const selectedFix =
      selectedFixtureId !== "all"
        ? fixtures.find((f) => f.id === selectedFixtureId) ?? null
        : null;

    const pool: LivePlayerMeta[] = [];
    for (const entry of indexedPlayers) {
      const p = entry.player;
      if (isHelpfulToMyRank(p.id)) continue;
      if (
        selectedFix &&
        p.teamId !== selectedFix.homeTeamId &&
        p.teamId !== selectedFix.awayTeamId
      ) {
        continue;
      }
      if (q.length > 0) {
        if (!entry.searchHaystack.includes(q)) continue;
      } else if (selectedFixtureId === "all") {
        const eo = rank.playerEoMap[p.id]?.nearEo ?? p.selectedByPercent;
        const actualMult = squad.multiplierByElement[p.id] ?? 0;
        if (eo - actualMult * 100 <= 4) continue;
      }
      pool.push(p);
    }

    return pool
      .sort((a, b) => {
        const aHas = deltasByPlayer[a.id] ? 1 : 0;
        const bHas = deltasByPlayer[b.id] ? 1 : 0;
        if (aHas !== bHas) return bHas - aHas;
        const netThreatA =
          (rank.playerEoMap[a.id]?.nearEo ?? a.selectedByPercent) -
          (squad.multiplierByElement[a.id] ?? 0) * 100;
        const netThreatB =
          (rank.playerEoMap[b.id]?.nearEo ?? b.selectedByPercent) -
          (squad.multiplierByElement[b.id] ?? 0) * 100;
        return netThreatB - netThreatA;
      })
      .slice(0, 16);
  }, [
    indexedPlayers,
    fixtures,
    selectedFixtureId,
    deferredSearch,
    rank.playerEoMap,
    squad.multiplierByElement,
    deltasByPlayer,
  ]);

  const activeEntries = Object.entries(deltasByPlayer)
    .map(([pidStr, d]) => ({
      player: playersById.get(Number(pidStr)) ?? null,
      delta: d,
    }))
    .filter(
      (x): x is { player: LivePlayerMeta; delta: number } => x.player !== null
    );

  const activeSimCapPlayer = effectiveSimCapId
    ? playersById.get(effectiveSimCapId) ?? null
    : null;
  const simTripleCapGain = activeSimCapPlayer
    ? (squadSlotById.get(activeSimCapPlayer.id)?.rawPoints ?? 0)
    : 0;
  const bestAltCap = rank.captainComparison.bestSquadAlternative;

  // Dialog context for currently tapped player
  const activeSlotInfo = activePlayer
    ? squadSlotById.get(activePlayer.id) ?? null
    : null;
  const activeStats = activePlayer
    ? getLiveStats(activePlayer.id)
    : EMPTY_LIVE_STATS;
  const activeCatalog = useMemo(() => {
    if (!activePlayer) return null;
    return buildPlayerEventCatalog(activePlayer, activeStats, copy);
  }, [activePlayer, activeStats, copy]);
  const activePlayerEvents = useMemo(
    () =>
      activePlayer
        ? (eventsByPlayer[activePlayer.id] ?? EMPTY_EVENT_MAP)
        : EMPTY_EVENT_MAP,
    [activePlayer, eventsByPlayer]
  );
  const activeEventChips = useMemo(() => {
    if (!activeCatalog) return [];
    const list: Array<{ spec: WhatIfEventSpec; count: number }> = [];
    for (const [evKey, cnt] of Object.entries(activePlayerEvents)) {
      const count = cnt ?? 0;
      const spec = activeCatalog.byId[evKey as WhatIfEventId];
      if (spec && count > 0) {
        list.push({ spec, count });
      }
    }
    return list;
  }, [activeCatalog, activePlayerEvents]);
  const activeDelta = activePlayer
    ? (deltasByPlayer[activePlayer.id] ?? 0)
    : 0;
  const activeEo = activePlayer
    ? (rank.playerEoMap[activePlayer.id]?.nearEo ??
      activePlayer.selectedByPercent)
    : 0;
  const activeIsSimCap =
    activePlayer !== null && activePlayer.id === effectiveSimCapId;

  const activeRealFactTags = useMemo(() => {
    if (!activePlayer) return [];
    const tags: Array<{ key: string; label: string; tone: "good" | "bad" | "gold" }> =
      [];
    if (activeStats.g > 0) {
      tags.push({
        key: "g",
        label: format(copy.whatIfLiveTagGoals, { n: activeStats.g }),
        tone: "good",
      });
    }
    if (activeStats.a > 0) {
      tags.push({
        key: "a",
        label: format(copy.whatIfLiveTagAssists, { n: activeStats.a }),
        tone: "good",
      });
    }
    if (activeStats.cs > 0 && cleanSheetPointsForPosition(activePlayer.positionId) > 0) {
      tags.push({ key: "cs", label: copy.whatIfLiveTagCs, tone: "good" });
    }
    if (activeStats.bon > 0) {
      tags.push({
        key: "bon",
        label: format(copy.whatIfLiveTagBonus, { n: activeStats.bon }),
        tone: "gold",
      });
    }
    if (activeStats.def > 0) {
      tags.push({ key: "def", label: copy.whatIfLiveTagDefcon, tone: "good" });
    }
    if (activeStats.yc > 0) {
      tags.push({ key: "yc", label: copy.whatIfLiveTagYc, tone: "gold" });
    }
    if (activeStats.rc > 0) {
      tags.push({ key: "rc", label: copy.whatIfLiveTagRc, tone: "bad" });
    }
    return tags;
  }, [activePlayer, activeStats, copy]);

  const displaySquad = useMemo(
    () => ({
      ...squad,
      activeChip: simBenchBoost && canSimulateChips ? "bboost" : squad.activeChip,
    }),
    [squad, simBenchBoost, canSimulateChips]
  );

  return (
    <div className="flex flex-col gap-3.5 md:mx-auto md:max-w-3xl lg:mx-0 lg:grid lg:max-w-none lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-stretch lg:gap-x-5 lg:gap-y-3">
      {/* LAYER 1: ALWAYS-VISIBLE BEFORE → AFTER RANK BAR (Mobile: sticky full-width | Desktop: directly above Main 3D Pitch in Col 1-7) */}
      <div className="live-whatif-sticky-bar lg:col-span-7 lg:col-start-1 lg:row-start-1">
        <div className="live-kpi-card-rank px-3.5 py-2.5 text-white shadow-md sm:px-4 sm:py-3">
          <div className="flex items-center justify-between gap-2 tabular-nums">
            {/* Current (Before) */}
            <div className="min-w-0">
              <span className="block text-[length:var(--text-badge-micro)] font-bold text-white/65">
                {copy.whatIfLiveRankLabel}
              </span>
              <span
                dir="ltr"
                className="block font-heading text-sm font-extrabold text-white/90 sm:text-base"
              >
                #{numFmt.format(rank.postSubsRank)}
              </span>
              <span className="block text-[length:var(--text-badge-micro)] font-semibold text-white/60">
                {formatPointsText(squad.netGwPoints, copy)}
              </span>
            </div>

            {/* Center Arrow / Live Swing Badge */}
            <div className="flex shrink-0 flex-col items-center gap-0.5">
              {simResult.hasChanges && simResult.rankSwing !== 0 ? (
                <span
                  dir="ltr"
                  className={cn(
                    "inline-flex items-center rounded-full px-2.5 py-0.5 font-heading text-xs font-black",
                    simResult.rankSwing > 0
                      ? "live-arrow-up"
                      : "live-arrow-down"
                  )}
                >
                  {simResult.rankSwing > 0
                    ? `▲ +${formatCompactRankSymbol(simResult.rankSwing)}`
                    : `▼ -${formatCompactRankSymbol(simResult.rankSwing)}`}
                </span>
              ) : (
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 text-white/40 rtl:rotate-180"
                />
              )}
              {simResult.gwDelta !== 0 ? (
                <span
                  dir="ltr"
                  className={cn(
                    "font-heading text-[length:var(--text-badge-micro)] font-extrabold",
                    simResult.gwDelta > 0 ? "text-pitch" : "text-danger"
                  )}
                >
                  {simResult.gwDelta > 0
                    ? `+${simResult.gwDelta}`
                    : simResult.gwDelta}
                </span>
              ) : null}
            </div>

            {/* What-If (After) + Reset */}
            <div className="flex items-center gap-2">
              <div className="min-w-0 text-end">
                <span className="block text-[length:var(--text-badge-micro)] font-bold text-pitch/90">
                  {copy.whatIfSimRank}
                </span>
                <span
                  dir="ltr"
                  className={cn(
                    "block font-heading text-sm font-black sm:text-base",
                    simResult.rankSwing > 0
                      ? "text-pitch"
                      : simResult.rankSwing < 0
                        ? "text-danger"
                        : "text-white"
                  )}
                >
                  #{numFmt.format(simResult.simRank)}
                </span>
                <span className="block text-[length:var(--text-badge-micro)] font-semibold text-sky-bright">
                  {formatPointsText(simResult.simGw, copy)}
                </span>
              </div>

              {simResult.hasChanges ? (
                <button
                  type="button"
                  onClick={handleResetAll}
                  aria-label={copy.whatIfReset}
                  className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white transition-colors hover:bg-white/20"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Slim Removable Active Scenarios Strip (click name to edit, × to remove) */}
          {simResult.hasChanges ? (
            <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-white/12 pt-2">
              {simCaptainId !== null &&
              simCaptainId !== squad.activeCaptainId &&
              activeSimCapPlayer ? (
                <button
                  type="button"
                  onClick={() => setSimCaptainId(null)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-gold/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-gold hover:bg-gold/30"
                >
                  <span>
                    {renderWithLtrTokens(copy.whatIfChipCapActive, {
                      name: activeSimCapPlayer.webName,
                    })}
                  </span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {benchSwapApplied && !simBenchBoost ? (
                <button
                  type="button"
                  onClick={() => setBenchSwapApplied(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-sky-bright/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-sky-bright hover:bg-sky-bright/30"
                >
                  <span>{copy.whatIfChipBenchSwapActive}</span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {simBenchBoost ? (
                <button
                  type="button"
                  onClick={() => setSimBenchBoost(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-pitch/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-pitch hover:bg-pitch/30"
                >
                  <span>{copy.chipBenchBoost}</span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {simTripleCap ? (
                <button
                  type="button"
                  onClick={() => setSimTripleCap(false)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-pitch/20 px-2 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-pitch hover:bg-pitch/30"
                >
                  <span>{copy.chipTripleCaptain}</span>
                  <X aria-hidden="true" className="size-2.5" />
                </button>
              ) : null}

              {activeEntries.map((item) => (
                <div
                  key={item.player.id}
                  className="inline-flex items-center overflow-hidden rounded-full bg-white/14 text-[length:var(--text-badge-micro)] font-bold text-white"
                >
                  <button
                    type="button"
                    onClick={() => setActivePlayer(item.player)}
                    className="inline-flex cursor-pointer items-center gap-1 py-0.5 ps-2 pe-1 hover:bg-white/10"
                  >
                    <span dir="ltr">{item.player.webName}</span>
                    <span
                      dir="ltr"
                      className={cn(
                        "font-heading font-black",
                        item.delta > 0 ? "text-pitch" : "text-danger"
                      )}
                    >
                      {item.delta > 0 ? `+${item.delta}` : item.delta}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleClearPlayer(item.player.id)}
                    aria-label={format(copy.whatIfRemoveEventAria, {
                      event: item.player.webName,
                    })}
                    className="inline-flex cursor-pointer items-center justify-center border-s border-white/15 px-1.5 py-0.5 opacity-80 hover:bg-danger/60 hover:opacity-100"
                  >
                    <X aria-hidden="true" className="size-2.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        </div>

        {/* Mobile-Only 2-Mode Switcher (Hidden on Desktop where Pitch + Rank Threats sit side-by-side) */}
        {!isDesktop ? (
          <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-200/90 bg-white p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => startTransition(() => setWorkspaceMode("pitch"))}
              className={cn(
                "h-9 cursor-pointer rounded-xl px-3 text-xs font-extrabold transition-colors sm:text-sm",
                workspaceMode === "pitch"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.whatIfModePitch}
            </button>
            <button
              type="button"
              onClick={() => startTransition(() => setWorkspaceMode("threats"))}
              className={cn(
                "h-9 cursor-pointer rounded-xl px-3 text-xs font-extrabold transition-colors sm:text-sm",
                workspaceMode === "threats"
                  ? "bg-navy text-pitch shadow-2xs"
                  : "text-slate-600 hover:text-navy"
              )}
            >
              {copy.whatIfModeRivals}
            </button>
          </div>
        ) : null}

        {/* RANK THREATS & ZERO-SCROLL CREST MATCH GRID (Mounted ONLY on Desktop OR Mobile threats mode) */}
        {isDesktop || workspaceMode === "threats" ? (
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:flex lg:h-full lg:min-h-0 lg:flex-col">
          <div className="shrink-0 space-y-2.5 border-b border-slate-100 px-3 py-3 sm:px-4">
            {/* All Rank Threats Full-Width Selector */}
            <button
              type="button"
              onClick={() => startTransition(() => setSelectedFixtureId("all"))}
              className={cn(
                "flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                selectedFixtureId === "all"
                  ? "border-navy bg-navy text-pitch shadow-2xs"
                  : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
              )}
            >
              <span>{copy.whatIfAllMatchesOption}</span>
            </button>

            {/* Zero-Horizontal-Scroll Match Grid with Team Crests */}
            {fixtures.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-[length:var(--text-badge-micro)] font-extrabold text-slate-400">
                  {copy.whatIfPickMatchLabel}
                </p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
                  {fixtures.map((fix) => {
                    const isSelected = selectedFixtureId === fix.id;
                    const isLive = fix.started && !fix.finished;
                    return (
                      <button
                        key={fix.id}
                        type="button"
                        onClick={() =>
                          startTransition(() =>
                            setSelectedFixtureId(isSelected ? "all" : fix.id)
                          )
                        }
                        dir="ltr"
                        className={cn(
                          "flex h-9.5 cursor-pointer items-center justify-between gap-1 rounded-xl border px-2 font-heading transition-all tabular-nums",
                          isSelected
                            ? "border-navy bg-navy text-white shadow-2xs"
                            : isLive
                              ? "border-pitch/50 bg-pitch-soft/35 text-navy hover:border-pitch-strong"
                              : "border-slate-200 bg-slate-50/75 text-navy hover:border-navy/35 hover:bg-white"
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1">
                          <TeamBadge
                            code={fix.homeCode}
                            shortName={fix.homeShort}
                            className="size-4 shrink-0"
                          />
                          <span className="truncate text-[length:var(--text-live-micro)] font-extrabold">
                            {fix.homeShort}
                          </span>
                        </span>

                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-black",
                            isSelected
                              ? "bg-white/15 text-pitch"
                              : isLive
                                ? "bg-pitch text-navy-deep"
                                : "bg-white text-navy ring-1 ring-slate-200/80"
                          )}
                        >
                          {isLive ? (
                            <span className="size-1.5 rounded-full bg-current animate-live-pulse" />
                          ) : null}
                          {fix.started
                            ? `${fix.homeScore ?? 0}-${fix.awayScore ?? 0}`
                            : copy.whatIfVsShort}
                        </span>

                        <span className="flex min-w-0 items-center justify-end gap-1">
                          <span className="truncate text-[length:var(--text-live-micro)] font-extrabold">
                            {fix.awayShort}
                          </span>
                          <TeamBadge
                            code={fix.awayCode}
                            shortName={fix.awayShort}
                            className="size-4 shrink-0"
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Clean Search */}
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400"
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.whatIfSearchPlaceholder}
                aria-label={copy.whatIfSearchPlaceholder}
                className="h-9 rounded-xl ps-9 text-xs"
              />
            </div>

            <p className="text-[length:var(--text-live-micro)] font-semibold text-slate-500">
              {copy.whatIfRivalTapHint}
            </p>
          </div>

          {catalogLoading && allPlayers.length === 0 ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-12 w-full rounded-xl" />
              ))}
            </div>
          ) : threatPlayersList.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-slate-500 lg:flex lg:flex-1 lg:items-center lg:justify-center">
              {search.trim().length > 0
                ? copy.whatIfEmptySearch
                : copy.whatIfEmptyThreatsInMatch}
            </p>
          ) : (
            <div className="lg:relative lg:min-h-0 lg:flex-1">
              <div className="live-thin-scroll divide-y divide-slate-100 lg:absolute lg:inset-0 lg:overflow-y-auto">
                {threatPlayersList.map((player) => {
                const eo =
                  rank.playerEoMap[player.id]?.nearEo ??
                  player.selectedByPercent;
                const delta = deltasByPlayer[player.id] ?? 0;
                const pStats = getLiveStats(player.id);
                const actualMult = squad.multiplierByElement[player.id] ?? 0;
                const slotInfo = squadSlotById.get(player.id);
                const hurtPct = Math.max(
                  0,
                  Math.round(eo - actualMult * 100)
                );

                return (
                  <button
                    key={player.id}
                    type="button"
                    onClick={() => setActivePlayer(player)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2.5 px-3.5 py-2.5 text-start transition-colors hover:bg-slate-50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="live-trio-portrait-stage relative flex size-9 shrink-0 items-end justify-center overflow-hidden rounded-full">
                        <PlayerImage
                          code={player.code}
                          alt={player.webName}
                          size={110}
                          className="size-full object-cover object-top"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <TeamBadge
                            code={player.teamCode}
                            shortName={player.teamShort}
                            className="size-3.5 shrink-0"
                          />
                          <span
                            dir="ltr"
                            className="truncate text-xs font-extrabold text-navy"
                          >
                            {player.webName}
                          </span>
                          {actualMult > 0 && hurtPct > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded bg-danger/10 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold text-danger tabular-nums">
                              {(() => {
                                const hasMinus =
                                  copy.whatIfHurtsBadge.includes("-{pct}%");
                                const parts = copy.whatIfHurtsBadge.split(
                                  hasMinus ? "-{pct}%" : "{pct}%"
                                );
                                return (
                                  <>
                                    {parts[0]}
                                    <span dir="ltr" className="inline-block">
                                      {hasMinus ? `-${hurtPct}%` : `${hurtPct}%`}
                                    </span>
                                    {parts[1] ?? ""}
                                  </>
                                );
                              })()}
                            </span>
                          ) : slotInfo?.isBench ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-bold text-slate-600">
                              {copy.whatIfRoleBench}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[length:var(--text-live-micro)] text-slate-500 tabular-nums">
                          {format(copy.matchEoShort, { pct: Math.round(eo) })}
                          {pStats.started
                            ? ` · ${formatPointsText(pStats.pts, copy)}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 tabular-nums">
                      {delta !== 0 ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "rounded-lg px-2 py-0.5 font-heading text-xs font-black",
                            delta > 0
                              ? "bg-pitch text-navy-deep"
                              : "bg-danger text-white"
                          )}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </span>
                      ) : null}
                      <ChevronRight
                        aria-hidden="true"
                        className="size-4 text-slate-400 rtl:rotate-180"
                      />
                    </div>
                  </button>
                );
              })}
              </div>
            </div>
          )}
        </section>
        ) : null}

      {/* INTERACTIVE PITCH + QUICK WHAT-IF IDEAS (Mounted ONLY on Desktop OR Mobile pitch mode) */}
      {isDesktop || workspaceMode === "pitch" ? (
      <div className="space-y-3 lg:col-span-7 lg:col-start-1 lg:row-start-2 lg:block">
        <p className="text-center text-xs font-semibold text-slate-500">
          {copy.whatIfPitchTapHint}
        </p>

        <LivePitchView
          squad={displaySquad}
          playerEoMap={rank.playerEoMap}
          simOverrideByElement={pitchOverrides}
          onCardClick={handlePitchCardClick}
          locale={locale}
          compactHeader
        />

        {bestAltCap || rank.bestBenchSwap || canSimulateChips ? (
          <section className="rounded-2xl border border-slate-200/90 bg-white px-3.5 py-3 shadow-xs">
            <p className="mb-2 flex items-center gap-1.5 text-[length:var(--text-live-micro)] font-extrabold text-slate-500">
              <Zap aria-hidden="true" className="size-3 text-pitch-strong" />
              <span>{copy.whatIfQuickIdeasLabel}</span>
            </p>

            <div className="flex flex-wrap gap-1.5">
              {bestAltCap ? (
                <button
                  type="button"
                  onClick={() =>
                    setSimCaptainId(
                      simCaptainId === bestAltCap.player.id
                        ? null
                        : bestAltCap.player.id
                    )
                  }
                  className={cn(
                    "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                    simCaptainId === bestAltCap.player.id
                      ? "border-navy bg-navy text-pitch"
                      : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                  )}
                >
                  <span>
                    {renderWithLtrTokens(copy.whatIfChipCapActive, {
                      name: bestAltCap.player.webName,
                    })}
                  </span>
                  <span
                    dir="ltr"
                    className={cn(
                      "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                      simCaptainId === bestAltCap.player.id
                        ? "bg-pitch/20 text-pitch"
                        : "live-arrow-up-light"
                    )}
                  >
                    +{bestAltCap.missedExtraPoints}
                  </span>
                </button>
              ) : null}

              {rank.bestBenchSwap ? (
                <button
                  type="button"
                  onClick={() => {
                    setBenchSwapApplied((v) => !v);
                    if (simBenchBoost) setSimBenchBoost(false);
                  }}
                  className={cn(
                    "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                    benchSwapApplied && !simBenchBoost
                      ? "border-navy bg-navy text-pitch"
                      : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                  )}
                >
                  <span>
                    {renderWithLtrTokens(copy.whatIfQuickBenchSwapClean, {
                      bench: rank.bestBenchSwap.benchPlayer.webName,
                      out: rank.bestBenchSwap.outStarter.webName,
                    })}
                  </span>
                  <span
                    dir="ltr"
                    className={cn(
                      "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                      benchSwapApplied && !simBenchBoost
                        ? "bg-pitch/20 text-pitch"
                        : "live-arrow-up-light"
                    )}
                  >
                    +{rank.bestBenchSwap.gainPoints}
                  </span>
                </button>
              ) : null}

              {canSimulateChips && squad.benchPoints > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setSimBenchBoost((v) => !v);
                    if (!simBenchBoost) setBenchSwapApplied(false);
                  }}
                  className={cn(
                    "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                    simBenchBoost
                      ? "border-navy bg-navy text-pitch"
                      : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                  )}
                >
                  <span>{copy.whatIfToggleBenchBoost}</span>
                  <span
                    dir="ltr"
                    className={cn(
                      "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                      simBenchBoost
                        ? "bg-pitch/20 text-pitch"
                        : "live-arrow-up-light"
                    )}
                  >
                    +{squad.benchPoints}
                  </span>
                </button>
              ) : null}

              {canSimulateChips ? (
                <button
                  type="button"
                  onClick={() => setSimTripleCap((v) => !v)}
                  className={cn(
                    "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition-colors",
                    simTripleCap
                      ? "border-navy bg-navy text-pitch"
                      : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35 hover:bg-white"
                  )}
                >
                  <span>{copy.whatIfToggleTripleCap}</span>
                  {simTripleCapGain > 0 ? (
                    <span
                      dir="ltr"
                      className={cn(
                        "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-live-micro)] font-black",
                        simTripleCap
                          ? "bg-pitch/20 text-pitch"
                          : "live-arrow-up-light"
                      )}
                    >
                      +{simTripleCapGain}
                    </span>
                  ) : null}
                </button>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>
      ) : null}

      {/* FOCUSED 1-PLAYER REALITY-AWARE EVENT DIALOG */}
      <Dialog
        open={activePlayer !== null}
        onOpenChange={(open) => {
          if (!open) setActivePlayer(null);
        }}
      >
        <DialogContent className="max-h-[88dvh] max-w-md overflow-x-hidden overflow-y-auto">
          {activePlayer && activeCatalog ? (
            <>
              <DialogHeader className="text-start">
                <div className="flex items-center gap-3">
                  <div className="live-trio-portrait-stage relative flex size-12 shrink-0 items-end justify-center overflow-hidden rounded-full">
                    <PlayerImage
                      code={activePlayer.code}
                      alt={activePlayer.webName}
                      size={110}
                      className="size-full object-cover object-top"
                    />
                  </div>
                  <div className="min-w-0">
                    <DialogTitle className="flex items-center gap-1.5 font-sans text-base font-extrabold text-navy">
                      <TeamBadge
                        code={activePlayer.teamCode}
                        shortName={activePlayer.teamShort}
                        className="size-4 shrink-0"
                      />
                      <span dir="ltr" className="truncate">
                        {activePlayer.webName}
                      </span>
                    </DialogTitle>
                    <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                      <span className="font-bold text-navy">
                        {formatPointsText(activeStats.pts, copy)}
                      </span>
                      <span>·</span>
                      <span>
                        {format(copy.matchEoShort, {
                          pct: Math.round(activeEo),
                        })}
                      </span>
                      {activeDelta !== 0 ? (
                        <span
                          dir="ltr"
                          className={cn(
                            "rounded-md px-1.5 py-0.5 font-heading text-[length:var(--text-badge-micro)] font-black",
                            activeDelta > 0
                              ? "bg-pitch text-navy-deep"
                              : "bg-danger text-white"
                          )}
                        >
                          {activeDelta > 0 ? `+${activeDelta}` : activeDelta}
                        </span>
                      ) : null}
                    </DialogDescription>
                    {activeRealFactTags.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {activeRealFactTags.map((tag) => (
                          <span
                            key={tag.key}
                            className={cn(
                              "rounded-md px-1.5 py-0.5 text-[length:var(--text-badge-micro)] font-extrabold",
                              tag.tone === "good"
                                ? "bg-pitch-soft text-pitch-strong"
                                : tag.tone === "gold"
                                  ? "bg-gold-soft text-navy"
                                  : "bg-danger/12 text-danger"
                            )}
                          >
                            {tag.label}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </DialogHeader>

              {/* Live Rank Preview Strip INSIDE the Dialog */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-navy-deep px-3 py-2 text-white tabular-nums">
                <div>
                  <span className="block text-[length:var(--text-badge-micro)] font-bold text-white/65">
                    {copy.whatIfSimRank}
                  </span>
                  <span
                    dir="ltr"
                    className="font-heading text-base font-black text-white"
                  >
                    #{numFmt.format(simResult.simRank)}
                  </span>
                </div>
                {simResult.rankSwing !== 0 ? (
                  <span
                    dir="ltr"
                    className={cn(
                      "rounded-full px-2.5 py-0.5 font-heading text-xs font-black",
                      simResult.rankSwing > 0
                        ? "live-arrow-up"
                        : "live-arrow-down"
                    )}
                  >
                    {simResult.rankSwing > 0
                      ? `▲ +${formatCompactRankSymbol(simResult.rankSwing)}`
                      : `▼ -${formatCompactRankSymbol(simResult.rankSwing)}`}
                  </span>
                ) : (
                  <span className="text-xs font-bold text-white/60">
                    {copy.whatIfNoChange}
                  </span>
                )}
              </div>

              {/* Removable Added Events Strip (Delete any individual event in 1 tap!) */}
              {activeEventChips.length > 0 ? (
                <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/90 p-2.5">
                  <p className="text-[length:var(--text-badge-micro)] font-extrabold text-slate-500">
                    {renderWithLtrTokens(copy.whatIfAddedEventsLabel, {
                      name: activePlayer.webName,
                    })}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeEventChips.map(({ spec, count }) => {
                      const totalPts = spec.step * count;
                      return (
                        <button
                          key={spec.id}
                          type="button"
                          onClick={() =>
                            handleRemoveEvent(activePlayer.id, spec.id)
                          }
                          aria-label={format(copy.whatIfRemoveEventAria, {
                            event: spec.label,
                          })}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[length:var(--text-live-micro)] font-extrabold transition-colors",
                            totalPts > 0
                              ? "border-pitch-strong/30 bg-white text-navy hover:border-danger hover:bg-danger/6 hover:text-danger"
                              : "border-danger/30 bg-white text-danger hover:bg-danger hover:text-white"
                          )}
                        >
                          <WhatIfEventIcon
                            kind={spec.icon}
                            cancelled={spec.cancelled}
                            className="size-3.5"
                          />
                          <span>{spec.label}</span>
                          {count > 1 ? (
                            <span dir="ltr" className="font-heading font-black">
                              ×{count}
                            </span>
                          ) : null}
                          <span
                            dir="ltr"
                            className={cn(
                              "font-heading font-black",
                              totalPts > 0 ? "text-pitch-strong" : "text-danger"
                            )}
                          >
                            {totalPts > 0 ? `+${totalPts}` : totalPts}
                          </span>
                          <X aria-hidden="true" className="size-3 opacity-75" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Captain / Bench Boost Quick Actions for Your Squad */}
              {activeSlotInfo?.isStarter ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSimCaptainId(
                        activePlayer.id === squad.activeCaptainId ||
                          activePlayer.id === simCaptainId
                          ? null
                          : activePlayer.id
                      )
                    }
                    className={cn(
                      "h-9 cursor-pointer rounded-xl border px-2.5 text-xs font-extrabold transition-colors",
                      activeIsSimCap
                        ? "border-navy bg-navy text-pitch"
                        : "border-gold/50 bg-gold-soft/50 text-navy hover:bg-gold-soft"
                    )}
                  >
                    {activeIsSimCap
                      ? copy.whatIfActiveCaptain
                      : copy.whatIfMakeCaptain}
                  </button>

                  {canSimulateChips ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeIsSimCap) {
                          setSimCaptainId(
                            activePlayer.id === squad.activeCaptainId
                              ? null
                              : activePlayer.id
                          );
                          setSimTripleCap(true);
                        } else {
                          setSimTripleCap((v) => !v);
                        }
                      }}
                      className={cn(
                        "h-9 cursor-pointer rounded-xl border px-2.5 text-xs font-extrabold transition-colors",
                        activeIsSimCap && simTripleCap
                          ? "border-pitch bg-pitch text-navy-deep"
                          : "border-slate-200 bg-slate-50 text-navy hover:border-navy/35"
                      )}
                    >
                      {activeIsSimCap && simTripleCap
                        ? copy.whatIfActiveTripleCap
                        : copy.whatIfMakeTripleCap}
                    </button>
                  ) : null}
                </div>
              ) : activeSlotInfo?.isBench && canSimulateChips ? (
                <button
                  type="button"
                  onClick={() => {
                    setSimBenchBoost((v) => !v);
                    if (!simBenchBoost) setBenchSwapApplied(false);
                  }}
                  className={cn(
                    "h-9 w-full cursor-pointer rounded-xl border px-3 text-xs font-extrabold transition-colors",
                    simBenchBoost
                      ? "border-navy bg-navy text-pitch"
                      : "border-pitch-strong/30 bg-pitch-soft/60 text-navy hover:bg-pitch-soft"
                  )}
                >
                  {copy.whatIfToggleBenchBoost}
                </button>
              ) : null}

              {/* SECTION 1: Positive Events (strictly valid for position & remaining headroom) */}
              {activeCatalog.positive.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[length:var(--text-live-micro)] font-extrabold text-pitch-strong">
                    {copy.whatIfAddEventsHeading}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {activeCatalog.positive.map((spec) => (
                      <EventTile
                        key={spec.id}
                        spec={spec}
                        count={activePlayerEvents[spec.id] ?? 0}
                        onAdd={() =>
                          handleAddEvent(activePlayer.id, spec.id, spec.max)
                        }
                        onDecrement={() =>
                          handleDecrementEvent(activePlayer.id, spec.id)
                        }
                        removeAriaLabel={format(copy.whatIfRemoveEventAria, {
                          event: spec.label,
                        })}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {/* SECTION 2: Undo Real GW Events (ONLY shown when this player has real events to cancel!) */}
              {activeCatalog.undoReal.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[length:var(--text-live-micro)] font-extrabold text-navy">
                    {copy.whatIfUndoRealHeading}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {activeCatalog.undoReal.map((spec) => (
                      <EventTile
                        key={spec.id}
                        spec={spec}
                        count={activePlayerEvents[spec.id] ?? 0}
                        onAdd={() =>
                          handleAddEvent(activePlayer.id, spec.id, spec.max)
                        }
                        onDecrement={() =>
                          handleDecrementEvent(activePlayer.id, spec.id)
                        }
                        removeAriaLabel={format(copy.whatIfRemoveEventAria, {
                          event: spec.label,
                        })}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {/* SECTION 3: Cards & Negative Events */}
              {activeCatalog.negative.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-[length:var(--text-live-micro)] font-extrabold text-danger">
                    {copy.whatIfCancelEventsHeading}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {activeCatalog.negative.map((spec) => (
                      <EventTile
                        key={spec.id}
                        spec={spec}
                        count={activePlayerEvents[spec.id] ?? 0}
                        onAdd={() =>
                          handleAddEvent(activePlayer.id, spec.id, spec.max)
                        }
                        onDecrement={() =>
                          handleDecrementEvent(activePlayer.id, spec.id)
                        }
                        removeAriaLabel={format(copy.whatIfRemoveEventAria, {
                          event: spec.label,
                        })}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Footer Actions */}
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                {activeEventChips.length > 0 ||
                simCaptainId === activePlayer.id ? (
                  <button
                    type="button"
                    onClick={() => handleClearPlayer(activePlayer.id)}
                    className="cursor-pointer text-xs font-bold text-slate-500 hover:text-danger"
                  >
                    {copy.whatIfClearPlayer}
                  </button>
                ) : (
                  <span />
                )}

                <Button
                  type="button"
                  size="sm"
                  onClick={() => setActivePlayer(null)}
                  className="btn-tactile-navy h-8.5 rounded-xl px-5 text-xs font-extrabold"
                >
                  {copy.whatIfDoneBtn}
                </Button>
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
