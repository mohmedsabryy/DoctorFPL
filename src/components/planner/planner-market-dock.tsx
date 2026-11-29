"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Plus,
  Search,
  SearchX,
  Sparkles,
  X,
} from "lucide-react";
import { PlayerImage } from "@/components/player-image";
import { PlayerBadges } from "@/components/players/player-badges";
import { PositionBadge } from "@/components/players/position-badge";
import { TeamBadge } from "@/components/team-badge";
import type { Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import {
  FPL_FINAL_GW,
  getPlayerGwXpts,
  getPlayerHorizonXpts,
} from "@/lib/planner-engine";
import type {
  PlannerDataset,
  PlannerPlayer,
  ResolvedPlannerGwState,
  SmartTransferSuggestion,
} from "@/lib/planner-types";
import { FPL_MAX_PER_CLUB, type FplPositionId } from "@/lib/fpl-rules";
import {
  normalizeSearchToken,
  playerArabicFallback,
} from "@/lib/player-names";
import { cn } from "@/lib/utils";

export type MarketTab = "players" | "smart" | "horizon";
type MarketSort = "gwXpts" | "next5Xpts" | "price" | "form" | "own";

const FDR_PILL_CLASSES: Record<number, string> = {
  1: "bg-fdr-1 text-white",
  2: "bg-fdr-2 text-navy",
  3: "bg-fdr-3 text-navy",
  4: "bg-fdr-4 text-white",
  5: "bg-fdr-5 text-white",
};

export function PlannerMarketDock({
  locale,
  dataset,
  gwState,
  smartSuggestions,
  activeTab,
  onTabChange,
  replacingPlayerId,
  addingPosId,
  onCancelContext,
  onExecuteSwap,
  onExecuteAddEmpty,
  onOpenPlayerDossier,
  inModal = false,
}: {
  locale: Locale;
  dataset: PlannerDataset;
  gwState: ResolvedPlannerGwState;
  smartSuggestions: ReadonlyArray<SmartTransferSuggestion>;
  activeTab: MarketTab;
  onTabChange: (tab: MarketTab) => void;
  replacingPlayerId: number | null;
  addingPosId: FplPositionId | null;
  onCancelContext: () => void;
  onExecuteSwap: (outId: number, inId: number) => void;
  onExecuteAddEmpty: (inId: number) => void;
  onOpenPlayerDossier: (playerId: number) => void;
  inModal?: boolean;
}) {
  const dictionary = getDictionary(locale);
  const copy = dictionary.planner.market;
  const playersCopy = dictionary.players;

  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState<number | null>(null);
  const [teamFilter, setTeamFilter] = useState<number | null>(null);
  const [affordableOnly, setAffordableOnly] = useState(false);
  const [sortBy, setSortBy] = useState<MarketSort>("gwXpts");
  const [pendingBuyCandidate, setPendingBuyCandidate] =
    useState<PlannerPlayer | null>(null);

  const gw = gwState.gameweekId;

  const replacingNode = useMemo(
    () =>
      replacingPlayerId
        ? (gwState.squad.find((s) => s.player.id === replacingPlayerId) ?? null)
        : null,
    [replacingPlayerId, gwState.squad]
  );

  const effectivePosFilter =
    replacingNode?.player.position.id ?? addingPosId ?? posFilter;

  const effectiveMaxBudgetTenths = useMemo(() => {
    if (replacingNode) {
      return replacingNode.sellingPrice + Math.max(0, gwState.bankTenths);
    }
    if (addingPosId !== null) {
      return Math.max(0, gwState.bankTenths);
    }
    return null;
  }, [replacingNode, addingPosId, gwState.bankTenths]);

  const squadIdsSet = useMemo(
    () => new Set(gwState.squad.map((s) => s.player.id)),
    [gwState.squad]
  );

  const clubCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const s of gwState.squad) {
      map.set(s.player.team.id, (map.get(s.player.team.id) ?? 0) + 1);
    }
    return map;
  }, [gwState.squad]);

  // Max possible selling price in each position so "Affordable" works even without selecting an outgoing player
  const maxSellByPos = useMemo(() => {
    const map: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    for (const s of gwState.squad) {
      const pId = s.player.position.id;
      if (s.sellingPrice > (map[pId] ?? 0)) {
        map[pId] = s.sellingPrice;
      }
    }
    return map;
  }, [gwState.squad]);

  const filteredPlayers = useMemo(() => {
    const token = normalizeSearchToken(search);
    const arClubs = dictionary.settings.clubs as Record<string, string>;

    const matched = dataset.players.filter((row) => {
      if (effectivePosFilter !== null && row.position.id !== effectivePosFilter) {
        return false;
      }
      if (teamFilter !== null && row.team.id !== teamFilter) {
        return false;
      }
      if (affordableOnly) {
        const cap =
          effectiveMaxBudgetTenths !== null
            ? effectiveMaxBudgetTenths
            : (maxSellByPos[row.position.id] ?? 0) +
              Math.max(0, gwState.bankTenths);
        if (row.nowCost > cap) return false;
      }
      if (token) {
        const hay = [
          row.webName,
          row.firstName,
          row.secondName,
          row.webNameAr,
          playerArabicFallback(row.webName, row.webNameAr),
          row.team.name,
          row.team.shortName,
          arClubs[row.team.shortName],
        ]
          .filter((v): v is string => typeof v === "string" && v.length > 0)
          .map(normalizeSearchToken)
          .join(" ");
        if (!hay.includes(token)) return false;
      }
      return true;
    });

    matched.sort((a, b) => {
      if (sortBy === "gwXpts") {
        return (
          getPlayerGwXpts(b, gw) - getPlayerGwXpts(a, gw) ||
          getPlayerHorizonXpts(b, gw, 5) - getPlayerHorizonXpts(a, gw, 5)
        );
      }
      if (sortBy === "next5Xpts") {
        return (
          getPlayerHorizonXpts(b, gw, 5) - getPlayerHorizonXpts(a, gw, 5) ||
          b.totalPoints - a.totalPoints
        );
      }
      if (sortBy === "price") {
        return b.nowCost - a.nowCost || b.totalPoints - a.totalPoints;
      }
      if (sortBy === "form") {
        return (b.form ?? 0) - (a.form ?? 0) || b.totalPoints - a.totalPoints;
      }
      return (
        (b.selectedByPercent ?? 0) - (a.selectedByPercent ?? 0) ||
        b.totalPoints - a.totalPoints
      );
    });

    return matched.slice(0, 60);
  }, [
    dataset.players,
    effectivePosFilter,
    teamFilter,
    affordableOnly,
    effectiveMaxBudgetTenths,
    maxSellByPos,
    gwState.bankTenths,
    search,
    dictionary.settings.clubs,
    sortBy,
    gw,
  ]);

  const horizonGws = useMemo(() => {
    const out: number[] = [];
    for (let g = gw; g <= Math.min(FPL_FINAL_GW, gw + 4); g += 1) {
      out.push(g);
    }
    return out;
  }, [gw]);

  const handleSelectCandidate = (candidate: PlannerPlayer) => {
    if (replacingNode) {
      onExecuteSwap(replacingNode.player.id, candidate.id);
      return;
    }

    const pos = candidate.position.id as FplPositionId;
    if ((gwState.emptySlotsByPos[pos] ?? 0) > 0) {
      onExecuteAddEmpty(candidate.id);
      return;
    }

    setPendingBuyCandidate(candidate);
  };

  const posLabelMap = playersCopy.positions.full as Record<number, string>;

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden bg-card",
        inModal
          ? "min-h-0 flex-1"
          : "planner-hud-shell rounded-2xl lg:max-h-[var(--planner-market-h)]"
      )}
    >
      {/* Top 3-Segment Dock Tabs */}
      <div className="shrink-0 border-b border-border bg-slate-50/90 p-2.5">
        <div className="fdr-segmented-track grid grid-cols-3 gap-1 rounded-xl p-1">
          {(
            [
              { id: "players", label: copy.tabPlayers },
              { id: "smart", label: copy.tabSmart },
              { id: "horizon", label: copy.tabHorizon },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={activeTab === tab.id}
              onClick={() => {
                setPendingBuyCandidate(null);
                onTabChange(tab.id);
              }}
              className={cn(
                "min-h-9 cursor-pointer rounded-lg px-2 py-1 text-center text-xs font-extrabold transition-all",
                activeTab === tab.id
                  ? "fdr-pill-active"
                  : "text-navy/75 hover:text-navy"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Active Context Banner (Replacing Player or Filling Empty Slot) */}
        {replacingNode || addingPosId !== null ? (
          <div className="bg-replacement-banner mt-2 flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs text-white">
            <span className="min-w-0 truncate font-bold">
              {replacingNode
                ? format(copy.replacingBanner, {
                    name: replacingNode.player.webName,
                    budget: ((effectiveMaxBudgetTenths ?? 0) / 10).toFixed(1),
                  })
                : format(copy.addingPosBanner, {
                    pos: posLabelMap[addingPosId!] ?? playersCopy.filters.mid,
                    budget: ((effectiveMaxBudgetTenths ?? 0) / 10).toFixed(1),
                  })}
            </span>
            <button
              type="button"
              onClick={onCancelContext}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md bg-white/15 px-2 py-0.5 text-chip-gw font-bold text-white hover:bg-white/25"
            >
              <X aria-hidden="true" className="size-3" />
              <span>{copy.cancelReplace}</span>
            </button>
          </div>
        ) : null}

        {/* Inline "Who leaves for Candidate?" Quick Selector */}
        {pendingBuyCandidate ? (
          <div className="mt-2 rounded-xl border border-sky-strong/35 bg-sky-soft p-2.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span dir="ltr" className="font-extrabold text-navy">
                + {pendingBuyCandidate.webName} (
                {format(dictionary.planner.hud.bankValue, {
                  value: (pendingBuyCandidate.nowCost / 10).toFixed(1),
                })}
                )
              </span>
              <button
                type="button"
                aria-label={dictionary.common.close}
                onClick={() => setPendingBuyCandidate(null)}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-navy/70 hover:bg-white"
              >
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1">
              {gwState.squad
                .filter(
                  (s) =>
                    s.player.position.id === pendingBuyCandidate.position.id
                )
                .map((s) => {
                  const clubAfter =
                    (clubCounts.get(pendingBuyCandidate.team.id) ?? 0) -
                    (s.player.team.id === pendingBuyCandidate.team.id ? 1 : 0);
                  const clubBlocked = clubAfter >= FPL_MAX_PER_CLUB;
                  const bankAfter =
                    gwState.bankTenths +
                    s.sellingPrice -
                    pendingBuyCandidate.nowCost;

                  return (
                    <button
                      key={s.player.id}
                      type="button"
                      disabled={clubBlocked}
                      onClick={() => {
                        onExecuteSwap(s.player.id, pendingBuyCandidate.id);
                        setPendingBuyCandidate(null);
                      }}
                      className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-card px-2.5 py-1.5 text-start transition-colors hover:border-pitch-strong disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <span className="flex items-center gap-1.5 font-bold text-navy">
                        <TeamBadge
                          code={s.player.team.code}
                          shortName={s.player.team.shortName}
                          className="size-3.5 shrink-0"
                        />
                        <span dir="ltr">{s.player.webName}</span>
                      </span>
                      <span
                        dir="ltr"
                        className={cn(
                          "font-heading font-extrabold tabular-nums",
                          bankAfter < 0 ? "text-danger" : "text-pitch-strong"
                        )}
                      >
                        {format(dictionary.planner.hud.bankValue, {
                          value: (s.sellingPrice / 10).toFixed(1),
                        })}{" "}
                        →{" "}
                        {format(dictionary.planner.hud.bankValue, {
                          value: (bankAfter / 10).toFixed(1),
                        })}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        ) : null}
      </div>

      {/* TAB 1: SEARCHABLE TRANSFER MARKET */}
      {activeTab === "players" ? (
        <>
          <div className="shrink-0 space-y-2 border-b border-border p-2.5">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={copy.searchPlaceholder}
                autoComplete="off"
                className="h-9 w-full rounded-xl border border-input bg-slate-50 ps-9 pe-8 text-xs font-medium text-navy placeholder:text-muted-foreground focus-visible:border-sky-strong focus-visible:bg-white focus-visible:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  aria-label={playersCopy.search.clear}
                  onClick={() => setSearch("")}
                  className="absolute inset-y-0 end-0 inline-flex w-8 cursor-pointer items-center justify-center text-muted-foreground hover:text-navy"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>

            {/* Position Segmented Bar */}
            {!replacingNode && addingPosId === null ? (
              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    { id: null, label: playersCopy.filters.allPositions },
                    { id: 1, label: playersCopy.filters.gkp },
                    { id: 2, label: playersCopy.filters.def },
                    { id: 3, label: playersCopy.filters.mid },
                    { id: 4, label: playersCopy.filters.fwd },
                  ] as const
                ).map((item) => {
                  const active = posFilter === item.id;
                  return (
                    <button
                      key={String(item.id)}
                      type="button"
                      onClick={() => setPosFilter(item.id)}
                      className={cn(
                        "h-8 cursor-pointer rounded-lg border text-chip-name font-bold transition-colors",
                        active
                          ? "border-navy bg-navy text-white"
                          : "border-border bg-card text-navy/80 hover:bg-muted"
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Club + Affordable + Sort Compact Row */}
            <div className="flex items-center gap-1.5">
              <select
                aria-label={playersCopy.filters.teamLabel}
                value={teamFilter ?? ""}
                onChange={(e) =>
                  setTeamFilter(e.target.value ? Number(e.target.value) : null)
                }
                className="h-8 min-w-0 flex-1 cursor-pointer rounded-lg border border-border bg-card px-2 text-chip-name font-bold text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <option value="">{playersCopy.filters.allTeams}</option>
                {dataset.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.shortName}
                  </option>
                ))}
              </select>

              <button
                type="button"
                aria-pressed={affordableOnly}
                onClick={() => setAffordableOnly((prev) => !prev)}
                className={cn(
                  "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2 text-chip-name font-bold transition-colors",
                  affordableOnly
                    ? "border-pitch-strong bg-pitch-soft text-pitch-strong"
                    : "border-border bg-card text-navy/80 hover:bg-muted"
                )}
              >
                {affordableOnly ? (
                  <Check aria-hidden="true" className="size-3" />
                ) : null}
                <span>{copy.affordableOnly}</span>
              </button>

              <select
                aria-label={dictionary.fdr.sort.label}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as MarketSort)}
                className="h-8 shrink-0 cursor-pointer rounded-lg border border-border bg-card px-2 text-chip-name font-bold text-navy focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <option value="gwXpts">
                  {format(copy.sortGwXpts, { gw })}
                </option>
                <option value="next5Xpts">{copy.sortNext5Xpts}</option>
                <option value="price">{copy.sortPrice}</option>
                <option value="form">{copy.sortForm}</option>
                <option value="own">{copy.sortOwn}</option>
              </select>
            </div>
          </div>

          {/* Scrollable Market Rows */}
          <div className="min-h-0 flex-1 divide-y divide-border/70 overflow-y-auto">
            {filteredPlayers.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <SearchX
                  aria-hidden="true"
                  className="size-6 text-muted-foreground/50"
                />
                <p className="text-xs font-semibold text-muted-foreground">
                  {format(playersCopy.search.noResultsBody, {
                    query: search || "—",
                  })}
                </p>
              </div>
            ) : (
              filteredPlayers.map((row) => {
                const inSquad = squadIdsSet.has(row.id);
                const clubCount = clubCounts.get(row.team.id) ?? 0;
                const clubCapBlocked =
                  !inSquad &&
                  clubCount >= FPL_MAX_PER_CLUB &&
                  replacingNode?.player.team.id !== row.team.id;

                const rowGwXpts = getPlayerGwXpts(row, gw);
                const row5Xpts = getPlayerHorizonXpts(row, gw, 5);

                const next3ClubTiles = [gw, gw + 1, gw + 2]
                  .filter((g) => g <= FPL_FINAL_GW)
                  .map((g) => dataset.teamFixtures[row.team.id]?.[g] ?? []);

                const overContextBudget =
                  effectiveMaxBudgetTenths !== null &&
                  row.nowCost > effectiveMaxBudgetTenths;

                return (
                  <div
                    key={row.id}
                    className={cn(
                      "flex items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-slate-50",
                      inSquad && "bg-slate-50/70 opacity-65"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPlayerDossier(row.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start focus-visible:outline-none"
                    >
                      <span className="size-9 shrink-0 overflow-hidden rounded-lg border border-border bg-slate-100">
                        <PlayerImage
                          code={row.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1">
                          <span
                            dir="ltr"
                            className="truncate font-sans text-xs font-extrabold text-navy"
                          >
                            {row.webName}
                          </span>
                          <PlayerBadges
                            availability={row.availability}
                            chanceOfPlaying={row.chanceOfPlaying}
                            locale={locale}
                          />
                        </span>

                        <span className="mt-0.5 flex items-center gap-1.5 text-chip-gw text-muted-foreground">
                          <TeamBadge
                            code={row.team.code}
                            shortName={row.team.shortName}
                            className="size-3.5 shrink-0"
                          />
                          <span dir="ltr" className="font-bold text-navy/80">
                            {row.team.shortName}
                          </span>
                          <PositionBadge
                            positionId={row.position.id}
                            label={row.position.shortName}
                            locale={locale}
                            className="px-1 py-0 text-chip-gw"
                          />
                          {/* Mini Next 3 FDR Strip */}
                          <span dir="ltr" className="hidden items-center gap-0.5 sm:inline-flex">
                            {next3ClubTiles.map((fxList, idx) => {
                              const first = fxList[0];
                              if (!first) {
                                return (
                                  <span
                                    key={idx}
                                    className="rounded-xs bg-slate-200 px-1 py-px font-bold text-slate-600"
                                  >
                                    —
                                  </span>
                                );
                              }
                              return (
                                <span
                                  key={first.fixtureId}
                                  className={cn(
                                    "rounded-xs px-1 py-px font-extrabold",
                                    FDR_PILL_CLASSES[first.difficulty] ??
                                      "bg-fdr-3 text-navy"
                                  )}
                                >
                                  {fxList.length > 1
                                    ? `${first.opponentShort}+`
                                    : first.opponentShort}
                                </span>
                              );
                            })}
                          </span>
                        </span>
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      <div className="flex flex-col items-end tabular-nums">
                        <span
                          dir="ltr"
                          className={cn(
                            "font-heading text-xs font-extrabold",
                            overContextBudget ? "text-danger" : "text-navy"
                          )}
                        >
                          {format(dictionary.planner.hud.bankValue, {
                            value: (row.nowCost / 10).toFixed(1),
                          })}
                        </span>
                        <span
                          dir="auto"
                          className="text-chip-gw font-bold text-pitch-strong"
                        >
                          {format(dictionary.planner.pitch.xptsUnit, {
                            pts:
                              // i18n-exempt: internal sort mode enum comparison
                              sortBy === "next5Xpts"
                                ? row5Xpts.toFixed(1)
                                : rowGwXpts.toFixed(1),
                          })}
                        </span>
                      </div>

                      {inSquad ? (
                        <span className="inline-flex h-8 min-w-14 items-center justify-center rounded-lg border border-border bg-slate-100 px-2 text-chip-gw font-bold text-muted-foreground">
                          {copy.inSquadTag}
                        </span>
                      ) : clubCapBlocked ? (
                        <span
                          dir="ltr"
                          className="inline-flex h-8 min-w-14 items-center justify-center rounded-lg border border-danger/25 bg-danger/10 px-2 text-chip-gw font-bold text-danger"
                        >
                          {format(copy.clubCapReached, {
                            club: row.team.shortName,
                          })}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSelectCandidate(row)}
                          className="inline-flex h-8 min-w-14 cursor-pointer items-center justify-center gap-1 rounded-lg bg-navy px-2.5 text-chip-name font-extrabold text-pitch transition-colors hover:bg-navy-light focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
                        >
                          {replacingNode ? (
                            <>
                              <ArrowLeftRight
                                aria-hidden="true"
                                className="size-3 shrink-0"
                              />
                              <span>{copy.swapAction}</span>
                            </>
                          ) : (
                            <>
                              <Plus
                                aria-hidden="true"
                                className="size-3 shrink-0"
                              />
                              <span>{copy.buyAction}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : null}

      {/* TAB 2: SMART STATISTICAL UPGRADES */}
      {activeTab === "smart" ? (
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
          <p className="text-xs font-semibold text-muted-foreground">
            {format(copy.smartSubtitle, {
              gw,
              endGw: Math.min(FPL_FINAL_GW, gw + 2),
              bank: (Math.max(0, gwState.bankTenths) / 10).toFixed(1),
            })}
          </p>

          {smartSuggestions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-slate-50 p-6 text-center text-xs font-semibold text-muted-foreground">
              {copy.smartEmpty}
            </div>
          ) : (
            smartSuggestions.map((item) => {
              const sign = item.net3GwGainAfterHit >= 0 ? "+" : "";
              return (
                <div
                  key={`${item.outPlayer.player.id}-${item.inPlayer.id}`}
                  className="rounded-xl border border-border bg-slate-50/75 p-3 transition-colors hover:border-pitch-strong/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="size-9 shrink-0 overflow-hidden rounded-lg border border-border bg-white opacity-80">
                        <PlayerImage
                          code={item.outPlayer.player.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>
                      <div className="min-w-0">
                        <span
                          dir="ltr"
                          className="block truncate font-sans text-xs font-bold text-muted-foreground line-through"
                        >
                          {item.outPlayer.player.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="text-chip-gw font-semibold text-muted-foreground tabular-nums"
                        >
                          {format(dictionary.planner.hud.bankValue, {
                            value: (item.outSellingPrice / 10).toFixed(1),
                          })}
                        </span>
                      </div>

                      <ArrowRight
                        aria-hidden="true"
                        className="mx-0.5 size-4 shrink-0 text-pitch-strong rtl:rotate-180"
                      />

                      <span className="size-9 shrink-0 overflow-hidden rounded-lg border border-pitch-strong/40 bg-white">
                        <PlayerImage
                          code={item.inPlayer.code}
                          alt=""
                          size={110}
                          className="player-avatar-face-zoom size-full object-cover object-top"
                        />
                      </span>
                      <div className="min-w-0">
                        <span
                          dir="ltr"
                          className="block truncate font-sans text-xs font-extrabold text-navy"
                        >
                          {item.inPlayer.webName}
                        </span>
                        <span
                          dir="ltr"
                          className="flex items-center gap-1 text-chip-gw font-bold text-navy/80 tabular-nums"
                        >
                          <TeamBadge
                            code={item.inPlayer.team.code}
                            shortName={item.inPlayer.team.shortName}
                            className="size-3 shrink-0"
                          />
                          {format(dictionary.planner.hud.bankValue, {
                            value: (item.inCost / 10).toFixed(1),
                          })}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onExecuteSwap(
                          item.outPlayer.player.id,
                          item.inPlayer.id
                        )
                      }
                      className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-pitch px-2.5 py-1 text-xs font-extrabold text-navy-deep transition-colors hover:bg-pitch-hover"
                    >
                      <Sparkles aria-hidden="true" className="size-3" />
                      <span>{copy.applyUpgrade}</span>
                    </button>
                  </div>

                  <div className="mt-2 flex items-center justify-between border-t border-border/60 pt-1.5 text-chip-gw font-bold tabular-nums">
                    <span
                      className={cn(
                        item.net3GwGainAfterHit >= 0
                          ? "text-pitch-strong"
                          : "text-gold-strong"
                      )}
                    >
                      {format(copy.net3GwBadge, {
                        sign,
                        pts: item.net3GwGainAfterHit.toFixed(1),
                      })}
                    </span>
                    <span className="text-muted-foreground">
                      {format(dictionary.settings.fplId.bankSublabel, {
                        value: (item.bankAfterTenths / 10).toFixed(1),
                      })}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : null}

      {/* TAB 3: 5-GW SQUAD FIXTURE & XPTS MATRIX */}
      {activeTab === "horizon" ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-navy text-white">
              <tr>
                <th className="px-2.5 py-2 text-start font-sans text-chip-name font-extrabold">
                  {playersCopy.columns.player}
                </th>
                {horizonGws.map((g) => (
                  <th
                    key={g}
                    className="px-1.5 py-2 text-center font-heading text-chip-name font-extrabold"
                  >
                    {format(dictionary.planner.timeline.gwShort, { gw: g })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {[...gwState.starters, ...gwState.bench].map((node, idx) => {
                const isBenchRow = idx >= gwState.starters.length;
                return (
                  <tr
                    key={node.player.id}
                    className={cn(
                      isBenchRow ? "bg-slate-100/80" : "bg-card"
                    )}
                  >
                    <td className="max-w-28 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenPlayerDossier(node.player.id)}
                        className="flex min-w-0 cursor-pointer items-center gap-1.5 text-start"
                      >
                        <TeamBadge
                          code={node.player.team.code}
                          shortName={node.player.team.shortName}
                          className="size-3.5 shrink-0"
                        />
                        <span
                          dir="ltr"
                          className="truncate font-sans text-xs font-bold text-navy"
                        >
                          {node.player.webName}
                        </span>
                      </button>
                    </td>

                    {horizonGws.map((g) => {
                      const fxList =
                        dataset.teamFixtures[node.player.team.id]?.[g] ?? [];
                      const first = fxList[0];
                      const cellXpts = getPlayerGwXpts(node.player, g);

                      return (
                        <td key={g} className="px-1 py-1 text-center">
                          {first ? (
                            <div
                              dir="ltr"
                              className={cn(
                                "rounded-md px-1 py-0.5 leading-tight",
                                FDR_PILL_CLASSES[first.difficulty] ??
                                  "bg-fdr-3 text-navy"
                              )}
                            >
                              <span className="block text-chip-gw font-extrabold">
                                {fxList.length > 1
                                  ? `${first.opponentShort}+`
                                  : first.opponentShort}
                              </span>
                              <span className="block text-chip-gw font-bold opacity-90 tabular-nums">
                                {cellXpts.toFixed(1)}
                              </span>
                            </div>
                          ) : (
                            <div className="rounded-md bg-slate-200 px-1 py-1 text-chip-gw font-bold text-slate-500">
                              —
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
