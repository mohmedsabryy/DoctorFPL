"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Container } from "@/components/container";
import { LocalTime } from "@/components/local-time";
import { TeamBadge } from "@/components/team-badge";
import { localePath, type Locale } from "@/i18n/config";
import { format, getDictionary } from "@/i18n/dictionaries";
import { clubCompactName, clubDisplayName } from "@/lib/club-name";
import { isValidManagerId } from "@/lib/fpl-api";
import type { HomeHeroNumbers } from "@/lib/homepage-config";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { cn } from "@/lib/utils";

type CountdownState = {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

type SavedManagerMeta = {
  id: number;
  teamName: string | null;
};

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const HERO_MANAGER_META_KEY = "doctorfpl:home:managerMeta";
const LIVE_MANAGER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function computeRemaining(iso: string, nowMs: number): CountdownState {
  const diff = Date.parse(iso) - nowMs;
  if (!Number.isFinite(diff) || diff <= 0) {
    return { expired: true, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const totalSec = Math.floor(diff / 1000);
  return {
    expired: false,
    days: Math.floor(totalSec / 86400),
    hours: Math.floor((totalSec % 86400) / 3600),
    minutes: Math.floor((totalSec % 3600) / 60),
    seconds: totalSec % 60,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function persistRememberedManager(id: number, teamName?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_MANAGER_STORAGE_KEY, String(id));
    if (teamName !== undefined) {
      window.localStorage.setItem(
        HERO_MANAGER_META_KEY,
        JSON.stringify({ id, teamName })
      );
    }
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    // i18n-exempt: HTTP browser cookie attribute header, never rendered.
    document.cookie = `${LIVE_MANAGER_COOKIE}=${id}; Path=/; Max-Age=${LIVE_MANAGER_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Ignore restricted storage/cookie contexts.
  }
}

function readCachedManagerMeta(
  fallbackId: number | null
): SavedManagerMeta | null {
  if (typeof window === "undefined") {
    return fallbackId !== null ? { id: fallbackId, teamName: null } : null;
  }
  try {
    const rawMeta = window.localStorage.getItem(HERO_MANAGER_META_KEY);
    if (rawMeta) {
      const parsed = JSON.parse(rawMeta) as {
        id?: unknown;
        teamName?: unknown;
      };
      if (
        typeof parsed.id === "number" &&
        isValidManagerId(parsed.id) &&
        (fallbackId === null || parsed.id === fallbackId)
      ) {
        return {
          id: parsed.id,
          teamName:
            typeof parsed.teamName === "string" && parsed.teamName.trim()
              ? parsed.teamName.trim()
              : null,
        };
      }
    }
    if (fallbackId !== null && isValidManagerId(fallbackId)) {
      return { id: fallbackId, teamName: null };
    }
    const rawGuest = window.localStorage.getItem(GUEST_MANAGER_STORAGE_KEY);
    if (rawGuest && /^\d+$/.test(rawGuest.trim())) {
      const n = Number(rawGuest.trim());
      if (isValidManagerId(n)) return { id: n, teamName: null };
    }
  } catch {
    // Ignore storage read errors.
  }
  return fallbackId !== null ? { id: fallbackId, teamName: null } : null;
}

function parseManagerIdInput(raw: string): number | null {
  const digits = raw.trim().replace(/^#/, "");
  if (!digits) return null;
  if (!/^\d+$/.test(digits)) return NaN;
  const n = Number(digits);
  return isValidManagerId(n) ? n : NaN;
}

export function HomeToolHero({
  locale,
  deadlineGw,
  upcomingGwId,
  exclusiveTotal,
  heroNumbers,
  initialManagerId,
}: {
  locale: Locale;
  deadlineGw: { id: number; deadlineTime: string } | null;
  upcomingGwId: number | null;
  exclusiveTotal: number;
  heroNumbers: HomeHeroNumbers;
  initialManagerId: number | null;
}) {
  const router = useRouter();
  const dict = getDictionary(locale);
  const v5 = dict.home.v5;

  const displayGw = deadlineGw?.id ?? heroNumbers.gwId ?? upcomingGwId ?? 1;
  const starCount = Math.max(exclusiveTotal, 140);

  const [nowMs, setNowMs] = useState<number | null>(null);
  const [savedManager, setSavedManager] = useState<SavedManagerMeta | null>(
    initialManagerId !== null ? { id: initialManagerId, teamName: null } : null
  );
  const [editingId, setEditingId] = useState(initialManagerId === null);
  const [inputValue, setInputValue] = useState(
    initialManagerId !== null ? String(initialManagerId) : ""
  );
  const [inputError, setInputError] = useState<string | null>(null);

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const cached = readCachedManagerMeta(initialManagerId);
    if (cached) {
      setSavedManager(cached);
      setInputValue(String(cached.id));
      setEditingId(false);
    }
  }, [initialManagerId]);

  useEffect(() => {
    if (!savedManager || savedManager.teamName) return;
    let active = true;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(
          `/api/live/manager-static?id=${savedManager.id}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          data?: { manager?: { teamName?: string } };
        };
        const resolvedName = json.data?.manager?.teamName?.trim() || null;
        if (active && resolvedName) {
          setSavedManager((prev) =>
            prev && prev.id === savedManager.id
              ? { ...prev, teamName: resolvedName }
              : prev
          );
          persistRememberedManager(savedManager.id, resolvedName);
        }
      } catch {
        // Silent fallback keeps numeric FPL ID cleanly visible
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [savedManager]);

  const countdown =
    deadlineGw && nowMs !== null
      ? computeRemaining(deadlineGw.deadlineTime, nowMs)
      : null;

  const navigateWithId = (target: "planner" | "live") => {
    const basePath = target === "planner" ? "/planner" : "/live";

    if (!editingId && savedManager) {
      persistRememberedManager(savedManager.id);
      router.push(localePath(locale, `${basePath}?id=${savedManager.id}`));
      return;
    }

    const parsed = parseManagerIdInput(inputValue);
    if (parsed === null) {
      setInputError(null);
      router.push(localePath(locale, basePath));
      return;
    }
    if (Number.isNaN(parsed)) {
      setInputError(v5.idInputInvalid);
      return;
    }

    setInputError(null);
    persistRememberedManager(
      parsed,
      savedManager?.id === parsed ? savedManager.teamName : null
    );
    setSavedManager({
      id: parsed,
      teamName: savedManager?.id === parsed ? savedManager.teamName : null,
    });
    setEditingId(false);
    router.push(localePath(locale, `${basePath}?id=${parsed}`));
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    navigateWithId("planner");
  };

  const quickChips = [
    {
      href: "/exclusive-teams",
      label: format(v5.chipExclusive, { count: starCount }),
    },
    { href: "/price-changes", label: v5.chipPriceChanges },
    { href: "/expected-data", label: v5.chipExpectedData },
    { href: "/studio", label: v5.chipStudio },
  ];

  const topCs = heroNumbers.topCleanSheet;
  const topScorer = heroNumbers.topGoalScorer;
  const topMover = heroNumbers.topPriceMover;
  const nextMatch = heroNumbers.nextFixture;

  const topCsClubLabel = topCs
    ? clubDisplayName(
        {
          name: topCs.nameEn,
          shortName: topCs.shortName,
          nameAr: topCs.nameAr,
          shortNameAr: topCs.shortNameAr,
        },
        locale,
        dict
      )
    : null;

  const topScorerName = topScorer
    ? locale === "ar"
      ? topScorer.webNameAr || topScorer.webName
      : topScorer.webName
    : null;

  const topMoverName = topMover
    ? locale === "ar"
      ? topMover.webNameAr || topMover.webName
      : topMover.webName
    : null;

  const nextHomeLabel = nextMatch
    ? clubCompactName(
        {
          name: nextMatch.homeNameEn,
          shortName: nextMatch.homeShort,
          nameAr: nextMatch.homeNameAr,
          shortNameAr: nextMatch.homeShortAr,
        },
        locale,
        dict
      )
    : null;

  const nextAwayLabel = nextMatch
    ? clubCompactName(
        {
          name: nextMatch.awayNameEn,
          shortName: nextMatch.awayShort,
          nameAr: nextMatch.awayNameAr,
          shortNameAr: nextMatch.awayShortAr,
        },
        locale,
        dict
      )
    : null;

  const hasHeroNumbers = Boolean(topCs || topScorer || topMover || nextMatch);

  return (
    <section aria-label={v5.toolsAriaLabel} className="home-v5-hero text-white">
      <Container className="py-6 sm:py-8 lg:py-9">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center lg:gap-8">
          {/* ============================================================= */}
          {/* MAIN COLUMN (~60%): Identity + Subtitle + FPL ID + Shortcuts  */}
          {/* ============================================================= */}
          <div className="min-w-0 lg:col-span-7">
            {/* Compact Integrated Deadline Pill */}
            {deadlineGw ? (
              <div className="home-v5-deadline-pill inline-flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-full px-3 py-1.5">
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="relative flex size-2 shrink-0"
                  >
                    <span className="absolute inline-flex size-full animate-live-pulse rounded-full bg-pitch motion-reduce:hidden" />
                    <span className="relative inline-flex size-2 rounded-full bg-pitch" />
                  </span>
                  <span className="text-xs font-semibold text-slate-100">
                    {countdown?.expired
                      ? format(v5.deadlineClosed, { gw: deadlineGw.id })
                      : format(v5.deadlinePrefix, { gw: deadlineGw.id })}
                  </span>
                </span>

                {!countdown?.expired ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-3 w-px bg-white/15"
                    />
                    <span className="inline-flex items-center gap-2 text-xs font-bold tabular-nums text-pitch">
                      {[
                        {
                          val: countdown ? pad2(countdown.days) : "--",
                          unit: v5.deadlineDays,
                        },
                        {
                          val: countdown ? pad2(countdown.hours) : "--",
                          unit: v5.deadlineHours,
                        },
                        {
                          val: countdown ? pad2(countdown.minutes) : "--",
                          unit: v5.deadlineMins,
                        },
                        {
                          val: countdown ? pad2(countdown.seconds) : "--",
                          unit: v5.deadlineSecs,
                        },
                      ].map((unit) => (
                        <span
                          key={unit.unit}
                          className="inline-flex items-baseline gap-0.5"
                        >
                          <span dir="ltr">{unit.val}</span>
                          <span className="text-micro font-medium text-slate-400">
                            {unit.unit}
                          </span>
                        </span>
                      ))}
                    </span>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* Balanced Display Headline with Clean Breathing Room */}
            <h1 className="home-display-title mt-4 max-w-xl text-xl text-white sm:text-2xl lg:text-3xl">
              {v5.heroTitle}
            </h1>

            {/* Light, Practical Subtitle on Both Mobile & Desktop */}
            <p className="mt-2.5 max-w-lg text-xs leading-relaxed text-slate-300 sm:text-sm">
              {v5.heroSubtitle}
            </p>

            {/* Interactive FPL Team ID Command Box */}
            <div className="home-v5-command-box mt-5 rounded-2xl p-3 sm:p-3.5">
              {!editingId && savedManager ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex min-w-0 items-center gap-2 text-xs sm:text-sm">
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full bg-pitch"
                      />
                      <span className="shrink-0 text-slate-400">
                        {v5.savedTeamLabel}:
                      </span>
                      <span className="truncate font-bold text-white">
                        {savedManager.teamName ?? `#${savedManager.id}`}
                      </span>
                      {savedManager.teamName ? (
                        <span
                          dir="ltr"
                          className="shrink-0 text-xs font-medium tabular-nums text-slate-400"
                        >
                          #{savedManager.id}
                        </span>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setInputValue(String(savedManager.id));
                        setInputError(null);
                        setEditingId(true);
                      }}
                      className="shrink-0 cursor-pointer text-xs font-semibold text-slate-400 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      {v5.changeTeamBtn}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                    <button
                      type="button"
                      onClick={() => navigateWithId("planner")}
                      className="home-v5-cta group inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold sm:px-5 sm:text-sm focus-visible:ring-2 focus-visible:ring-pitch focus-visible:ring-offset-2 focus-visible:ring-offset-home-hero-bg focus-visible:outline-none"
                    >
                      <span>{v5.ctaPlanner}</span>
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateWithId("live")}
                      className="home-v5-secondary-btn inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl px-4 text-xs font-semibold sm:px-5 sm:text-sm focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
                    >
                      {v5.ctaLiveRank}
                    </button>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleFormSubmit}
                  className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={inputValue}
                    onChange={(e) => {
                      setInputValue(e.target.value);
                      if (inputError) setInputError(null);
                    }}
                    placeholder={v5.idInputPlaceholder}
                    aria-label={v5.idInputAria}
                    className="home-v5-id-input min-h-11 w-full rounded-xl px-3.5 text-sm font-medium placeholder:text-slate-400 focus:outline-none sm:flex-1"
                  />

                  <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                    <button
                      type="submit"
                      className="home-v5-cta group inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap sm:px-5 sm:text-sm focus-visible:ring-2 focus-visible:ring-pitch focus-visible:ring-offset-2 focus-visible:ring-offset-home-hero-bg focus-visible:outline-none"
                    >
                      <span>{v5.ctaPlanner}</span>
                      <ArrowRight
                        aria-hidden="true"
                        className="size-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5"
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => navigateWithId("live")}
                      className="home-v5-secondary-btn inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl px-4 text-xs font-semibold whitespace-nowrap sm:px-5 sm:text-sm focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
                    >
                      {v5.ctaLiveRank}
                    </button>
                  </div>
                </form>
              )}

              {inputError ? (
                <p className="mt-2 px-0.5 text-xs font-medium text-danger">
                  {inputError}
                </p>
              ) : null}
            </div>

            {/* 4 Quick Tool Shortcuts: Clean 2x2 Grid on Mobile (Zero Clipping) + Inline Row on Desktop */}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              {quickChips.map((chip) => (
                <Link
                  key={chip.href}
                  href={localePath(locale, chip.href)}
                  className="home-v5-chip inline-flex min-h-9 items-center justify-center rounded-xl px-3 text-center text-xs font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none sm:justify-start"
                >
                  <span className="truncate">{chip.label}</span>
                </Link>
              ))}
            </div>
          </div>

          {/* ============================================================= */}
          {/* SIDE COLUMN (~40%): Single Calm Gameweek Numbers Card         */}
          {/* ============================================================= */}
          {hasHeroNumbers ? (
            <div className="min-w-0 lg:col-span-5">
              <div className="home-v5-panel overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <h2 className="text-xs font-bold text-slate-200 sm:text-sm">
                    {format(v5.gwNumbersTitle, { gw: displayGw })}
                  </h2>
                </div>

                <div className="divide-y divide-white/10">
                  {topCs && topCsClubLabel ? (
                    <Link
                      href={localePath(locale, "/expected-data")}
                      className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      <span className="text-xs text-slate-400">
                        {v5.gwNumCleanSheet}
                      </span>
                      <span className="flex min-w-0 items-center gap-2">
                        <TeamBadge
                          code={topCs.teamCode}
                          shortName={topCs.shortName}
                          className="size-4.5 shrink-0"
                        />
                        <span className="truncate text-xs font-semibold text-white">
                          {topCsClubLabel}
                        </span>
                        <span
                          dir="ltr"
                          className="shrink-0 text-xs font-bold tabular-nums text-pitch"
                        >
                          {topCs.cleanSheetPct}%
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-slate-500 transition-colors group-hover:text-white rtl:rotate-180"
                        />
                      </span>
                    </Link>
                  ) : null}

                  {topScorer && topScorerName ? (
                    <Link
                      href={localePath(locale, "/expected-data")}
                      className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      <span className="text-xs text-slate-400">
                        {v5.gwNumGoalThreat}
                      </span>
                      <span className="flex min-w-0 items-center gap-2">
                        <TeamBadge
                          code={topScorer.teamCode}
                          shortName={topScorer.teamShort}
                          className="size-4.5 shrink-0"
                        />
                        <span className="truncate text-xs font-semibold text-white">
                          {topScorerName}
                        </span>
                        <span
                          dir="ltr"
                          className="shrink-0 text-xs font-bold tabular-nums text-pitch"
                        >
                          {topScorer.goalPct}%
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-slate-500 transition-colors group-hover:text-white rtl:rotate-180"
                        />
                      </span>
                    </Link>
                  ) : null}

                  {topMover && topMoverName ? (
                    <Link
                      href={localePath(locale, "/price-changes")}
                      className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      <span className="text-xs text-slate-400">
                        {topMover.direction === "rise"
                          ? v5.gwNumPriceRise
                          : v5.gwNumPriceFall}
                      </span>
                      <span className="flex min-w-0 items-center gap-2">
                        <TeamBadge
                          code={topMover.teamCode}
                          shortName={topMover.teamShort}
                          className="size-4.5 shrink-0"
                        />
                        <span className="truncate text-xs font-semibold text-white">
                          {topMoverName}
                        </span>
                        <span
                          dir="ltr"
                          className={cn(
                            "shrink-0 text-xs font-bold tabular-nums",
                            topMover.direction === "rise"
                              ? "text-pitch"
                              : "text-danger"
                          )}
                        >
                          {topMover.direction === "rise"
                            ? "+£0.1 ▲" /* i18n-exempt: universal FPL price tick */
                            : "-£0.1 ▼" /* i18n-exempt: universal FPL price tick */}
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-slate-500 transition-colors group-hover:text-white rtl:rotate-180"
                        />
                      </span>
                    </Link>
                  ) : null}

                  {nextMatch && nextHomeLabel && nextAwayLabel ? (
                    <Link
                      href={localePath(locale, "/fixtures")}
                      className="group flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
                    >
                      <span className="text-xs text-slate-400">
                        {v5.gwNumNextMatch}
                      </span>
                      <span className="flex min-w-0 items-center gap-1.5">
                        <TeamBadge
                          code={nextMatch.homeCode}
                          shortName={nextMatch.homeShort}
                          className="size-4 shrink-0"
                        />
                        <span className="truncate text-xs font-semibold text-white">
                          {nextHomeLabel}
                        </span>
                        <span className="text-micro text-slate-500">
                          {"×" /* i18n-exempt: neutral match separator */}
                        </span>
                        <span className="truncate text-xs font-semibold text-white">
                          {nextAwayLabel}
                        </span>
                        <TeamBadge
                          code={nextMatch.awayCode}
                          shortName={nextMatch.awayShort}
                          className="size-4 shrink-0"
                        />
                        {nextMatch.kickoffTime ? (
                          <LocalTime
                            iso={nextMatch.kickoffTime}
                            locale={locale}
                            variant="time"
                            className="ms-1 shrink-0 text-micro font-semibold tabular-nums text-slate-300"
                          />
                        ) : null}
                        <ChevronRight
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-slate-500 transition-colors group-hover:text-white rtl:rotate-180"
                        />
                      </span>
                    </Link>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </Container>
    </section>
  );
}
