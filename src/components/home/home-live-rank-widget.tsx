"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Crown,
  Loader2,
  Minus,
  Radio,
  Search,
  TrendingUp,
  X,
} from "lucide-react";
import { DeadlineCountdown } from "@/components/deadline-countdown";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import type {
  HomeLiveGlobalSnapshot,
  HomeLiveWidgetConfig,
} from "@/lib/homepage-config";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { cn } from "@/lib/utils";

type ManagerLiveSummary = {
  managerId: number;
  managerName: string;
  teamName: string;
  gameweekId: number;
  netGwPoints: number;
  liveOverallRank: number | null;
  rankDelta: number | null;
  gwRank: number | null;
  captainName: string | null;
  captainPoints: number | null;
  safetyScore: number | null;
};

const LIVE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function readRememberedManagerId(): number | null {
  if (typeof document === "undefined") return null;
  const prefix = `${LIVE_MANAGER_COOKIE}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const parsed = Number(trimmed.slice(prefix.length));
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  return null;
}

function writeRememberedManagerId(managerId: number | null): void {
  if (typeof document === "undefined") return;
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  if (managerId === null) {
    document.cookie = `${LIVE_MANAGER_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
    return;
  }
  document.cookie = `${LIVE_MANAGER_COOKIE}=${managerId}; Path=/; Max-Age=${LIVE_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
}

function formatCompactRank(rank: number | null): string {
  if (rank === null || !Number.isFinite(rank)) return "--";
  if (rank >= 1_000_000) return `${(rank / 1_000_000).toFixed(2)}M`;
  if (rank >= 10_000) return `${Math.round(rank / 1_000)}K`;
  return rank.toLocaleString("en-US");
}

function extractSummaryFromApi(
  payload: unknown,
  fallbackId: number
): ManagerLiveSummary | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const data = root.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== "object") return null;

  const manager = (data.manager ?? {}) as Record<string, unknown>;
  const rankObj = (data.rank ?? {}) as Record<string, unknown>;
  const pointsObj = (data.points ?? {}) as Record<string, unknown>;
  const picks = Array.isArray(data.picks)
    ? (data.picks as Array<Record<string, unknown>>)
    : [];

  const captain = picks.find((p) => p.isCaptain === true) ?? null;

  const netGwPoints = Number(
    pointsObj.netGwPoints ?? pointsObj.liveGwPoints ?? pointsObj.gwPoints ?? 0
  );
  const liveOverallRank =
    typeof rankObj.liveOverallRank === "number"
      ? rankObj.liveOverallRank
      : typeof rankObj.overallRank === "number"
        ? rankObj.overallRank
        : null;
  const preGwRank =
    typeof rankObj.preGwRank === "number" ? rankObj.preGwRank : null;
  const rankDelta =
    typeof rankObj.rankDelta === "number"
      ? rankObj.rankDelta
      : liveOverallRank !== null && preGwRank !== null
        ? preGwRank - liveOverallRank
        : null;
  const gwRank =
    typeof rankObj.liveGwRank === "number"
      ? rankObj.liveGwRank
      : typeof rankObj.gwRank === "number"
        ? rankObj.gwRank
        : null;
  const safetyScore =
    typeof rankObj.safetyScore === "number"
      ? Math.round(rankObj.safetyScore)
      : null;

  return {
    managerId:
      typeof manager.id === "number" ? manager.id : fallbackId,
    managerName: String(manager.managerName ?? ""),
    teamName: String(manager.teamName ?? ""),
    gameweekId: Number(data.gameweekId ?? 1),
    netGwPoints: Number.isFinite(netGwPoints) ? Math.round(netGwPoints) : 0,
    liveOverallRank,
    rankDelta,
    gwRank,
    captainName: captain ? String(captain.webName ?? "") : null,
    captainPoints:
      captain && typeof captain.effectivePoints === "number"
        ? captain.effectivePoints
        : captain && typeof captain.livePoints === "number"
          ? captain.livePoints * Number(captain.multiplier ?? 2)
          : null,
    safetyScore,
  };
}

export function HomeLiveRankWidget({
  locale,
  deadlineGw,
  liveGlobal,
  widgetConfig,
  initialManagerId,
}: {
  locale: Locale;
  deadlineGw: { id: number; deadlineTime: string } | null;
  liveGlobal: HomeLiveGlobalSnapshot | null;
  widgetConfig: HomeLiveWidgetConfig;
  initialManagerId: number | null;
}) {
  const copy = getDictionary(locale).home.v2;
  const [managerId, setManagerId] = useState<number | null>(initialManagerId);
  const [inputValue, setInputValue] = useState("");
  const [summary, setSummary] = useState<ManagerLiveSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showInput, setShowInput] = useState(false);

  const fetchManagerLive = useCallback(
    async (id: number, persistCookie: boolean) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/live/manager?id=${id}&lite=1`, {
          cache: "no-store",
        });
        if (!res.ok) {
          setErrorMsg(copy.liveWidgetNotFound);
          setSummary(null);
          return;
        }
        const json = (await res.json()) as unknown;
        const parsed = extractSummaryFromApi(json, id);
        if (!parsed) {
          setErrorMsg(copy.liveWidgetUpdating);
          setSummary(null);
          return;
        }
        setSummary(parsed);
        setManagerId(id);
        setShowInput(false);
        if (persistCookie) {
          writeRememberedManagerId(id);
        }
      } catch {
        setErrorMsg(copy.liveWidgetNotFound);
      } finally {
        setLoading(false);
      }
    },
    [copy.liveWidgetNotFound, copy.liveWidgetUpdating]
  );

  // Hydrate remembered FPL ID from cookie or account on mount
  useEffect(() => {
    if (!widgetConfig.enabled) return;
    const target = initialManagerId ?? readRememberedManagerId();
    if (target) {
      setManagerId(target);
      void fetchManagerLive(target, false);
    }
  }, [initialManagerId, widgetConfig.enabled, fetchManagerLive]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inputValue.replace(/\D/g, "");
    const parsed = Number(cleaned);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 30_000_000) {
      setErrorMsg(copy.liveWidgetInvalidId);
      return;
    }
    void fetchManagerLive(parsed, true);
  };

  const handleClearManager = () => {
    setSummary(null);
    setManagerId(null);
    setInputValue("");
    setErrorMsg(null);
    setShowInput(false);
    writeRememberedManagerId(null);
  };

  const liveHref = managerId
    ? localePath(locale, `/live?id=${managerId}`)
    : localePath(locale, "/live");

  const isGreenArrow = (summary?.rankDelta ?? 0) > 0;
  const isRedArrow = (summary?.rankDelta ?? 0) < 0;

  return (
    <div className="home-command-dock flex h-full flex-col justify-between gap-4 rounded-3xl p-4 text-white sm:p-5">
      {/* 1. Deadline Countdown */}
      {deadlineGw ? (
        <DeadlineCountdown
          deadlineIso={deadlineGw.deadlineTime}
          gameweek={deadlineGw.id}
          locale={locale}
          variant="compact"
        />
      ) : null}

      {/* 2. Live Rank Command Widget */}
      {widgetConfig.enabled ? (
        <div className="flex flex-1 flex-col justify-between rounded-2xl border border-white/12 bg-white/5 p-3.5 sm:p-4">
          {/* Widget Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-7 items-center justify-center rounded-lg bg-pitch/20 text-pitch">
                <TrendingUp aria-hidden="true" className="size-4" />
              </span>
              <div>
                <p className="font-heading text-xs font-extrabold tracking-wide text-white">
                  {copy.liveWidgetTitle}
                </p>
                {liveGlobal ? (
                  <p className="flex items-center gap-1 text-micro font-bold text-white/65">
                    {liveGlobal.isLiveMatchday ? (
                      <>
                        <Radio
                          aria-hidden="true"
                          className="size-3 text-pitch"
                        />
                        <span className="text-pitch">
                          {format(copy.liveWidgetGwLive, {
                            gw: liveGlobal.gw,
                          })}
                        </span>
                      </>
                    ) : (
                      <span>
                        {format(copy.liveWidgetGwSummary, {
                          gw: liveGlobal.gw,
                        })}
                      </span>
                    )}
                  </p>
                ) : null}
              </div>
            </div>

            {summary ? (
              <button
                type="button"
                onClick={() => setShowInput((prev) => !prev)}
                className="cursor-pointer rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-micro font-bold text-white/80 transition-colors hover:bg-white/15 hover:text-white"
              >
                {copy.liveWidgetSwitchId}
              </button>
            ) : null}
          </div>

          {/* Manager Live Telemetry (when linked or looked up) */}
          {loading ? (
            <div className="my-4 flex items-center justify-center gap-2 py-4 text-xs font-bold text-white/75">
              <Loader2 aria-hidden="true" className="size-4 animate-spin text-pitch" />
              <span>{copy.liveWidgetLoading}</span>
            </div>
          ) : summary && !showInput ? (
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-navy-deep/75 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-white">
                    {summary.teamName || summary.managerName}
                  </p>
                  {summary.captainName ? (
                    <p className="mt-0.5 flex items-center gap-1 text-micro font-semibold text-sky-bright">
                      <Crown aria-hidden="true" className="size-3 text-gold" />
                      <span className="truncate">{summary.captainName}</span>
                      {summary.captainPoints !== null ? (
                        <span dir="ltr" className="tabular-nums text-white/80">
                          ({summary.captainPoints})
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={handleClearManager}
                  aria-label={copy.liveWidgetClearAria}
                  className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-white/50 hover:bg-white/10 hover:text-white"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="home-live-metric-tile rounded-xl p-2.5 text-center">
                  <p className="text-micro font-bold text-white/65">
                    {copy.liveWidgetGwPts}
                  </p>
                  <p
                    dir="ltr"
                    className="mt-0.5 font-heading text-xl font-extrabold tabular-nums text-pitch"
                  >
                    {summary.netGwPoints}
                  </p>
                </div>

                <div className="home-live-metric-tile rounded-xl p-2.5 text-center">
                  <p className="text-micro font-bold text-white/65">
                    {copy.liveWidgetLiveOr}
                  </p>
                  <p
                    dir="ltr"
                    className="mt-0.5 font-heading text-lg font-extrabold tabular-nums text-white"
                  >
                    {formatCompactRank(summary.liveOverallRank)}
                  </p>
                </div>

                <div className="home-live-metric-tile rounded-xl p-2.5 text-center">
                  <p className="text-micro font-bold text-white/65">
                    {copy.liveWidgetArrow}
                  </p>
                  <p
                    dir="ltr"
                    className={cn(
                      "mt-0.5 inline-flex items-center justify-center gap-0.5 font-heading text-sm font-extrabold tabular-nums",
                      isGreenArrow
                        ? "text-pitch"
                        : isRedArrow
                          ? "text-danger"
                          : "text-white/75"
                    )}
                  >
                    {isGreenArrow ? (
                      <ArrowUp aria-hidden="true" className="size-3.5" />
                    ) : isRedArrow ? (
                      <ArrowDown aria-hidden="true" className="size-3.5" />
                    ) : (
                      <Minus aria-hidden="true" className="size-3.5" />
                    )}
                    <span>
                      {summary.rankDelta !== null
                        ? formatCompactRank(Math.abs(summary.rankDelta))
                        : "--"}
                    </span>
                  </p>
                </div>
              </div>
            </div>
          ) : (
            /* Global GW Benchmarks + Inline Quick ID Lookup */
            <div className="mt-3 space-y-3">
              {widgetConfig.showGlobalStats && liveGlobal ? (
                <div className="grid grid-cols-3 gap-2">
                  <div className="home-live-metric-tile rounded-xl p-2 text-center">
                    <p className="text-micro font-bold text-white/65">
                      {copy.liveWidgetGlobalAvg}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-0.5 font-heading text-lg font-extrabold tabular-nums text-white"
                    >
                      {liveGlobal.overallAverage !== null
                        ? liveGlobal.overallAverage
                        : "--"}
                    </p>
                  </div>
                  <div className="home-live-metric-tile rounded-xl p-2 text-center">
                    <p className="text-micro font-bold text-white/65">
                      {copy.liveWidgetTop10k}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-0.5 font-heading text-lg font-extrabold tabular-nums text-pitch"
                    >
                      {liveGlobal.top10kAverage !== null
                        ? liveGlobal.top10kAverage
                        : "--"}
                    </p>
                  </div>
                  <div className="home-live-metric-tile rounded-xl p-2 text-center">
                    <p className="text-micro font-bold text-white/65">
                      {copy.liveWidgetElite}
                    </p>
                    <p
                      dir="ltr"
                      className="mt-0.5 font-heading text-lg font-extrabold tabular-nums text-sky-bright"
                    >
                      {liveGlobal.eliteAverage !== null
                        ? liveGlobal.eliteAverage
                        : "--"}
                    </p>
                  </div>
                </div>
              ) : null}

              {widgetConfig.allowQuickLookup ? (
                <form
                  onSubmit={handleLookupSubmit}
                  className="flex items-center gap-1.5"
                >
                  <div className="relative flex-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={inputValue}
                      onChange={(e) => setInputValue(e.target.value)}
                      placeholder={copy.liveWidgetInputPlaceholder}
                      aria-label={copy.liveWidgetInputPlaceholder}
                      className="h-10 w-full rounded-xl border border-white/18 bg-navy-deep/85 ps-3 pe-3 text-xs font-bold text-white placeholder:text-white/45 focus:border-pitch focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn-tactile-pitch inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-3.5 text-xs font-extrabold"
                  >
                    <Search aria-hidden="true" className="size-3.5" />
                    <span>{copy.liveWidgetTrackBtn}</span>
                  </button>
                </form>
              ) : null}

              {errorMsg ? (
                <p className="text-micro font-bold text-danger">{errorMsg}</p>
              ) : null}
            </div>
          )}

          {/* Footer CTA */}
          <Link
            href={liveHref}
            className="group mt-3.5 flex min-h-10 items-center justify-between rounded-xl border border-pitch/30 bg-pitch/12 px-3.5 text-xs font-extrabold text-pitch transition-colors hover:bg-pitch/20"
          >
            <span>{copy.liveWidgetOpenFull}</span>
            <ArrowRight
              aria-hidden="true"
              className="size-4 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
            />
          </Link>
        </div>
      ) : null}
    </div>
  );
}
