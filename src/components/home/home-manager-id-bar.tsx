"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/container";
import { localePath, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";

type SavedManagerMeta = {
  id: number;
  teamName: string | null;
};

const GUEST_MANAGER_STORAGE_KEY = "doctorfpl:live:guestManagerId";
const HERO_MANAGER_META_KEY = "doctorfpl:home:managerMeta";
const LIVE_MANAGER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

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

/**
 * Floating 30% White Split-Overlap FPL Team ID Card:
 * Straddles the dark-navy Hero edge and the light page surface so managers
 * immediately see their saved team or ID input above the fold on mobile & desktop.
 */
export function HomeManagerIdBar({
  locale,
  initialManagerId,
}: {
  locale: Locale;
  initialManagerId: number | null;
}) {
  const router = useRouter();
  const v5 = getDictionary(locale).home.v5;

  const [savedManager, setSavedManager] = useState<SavedManagerMeta | null>(
    initialManagerId !== null ? { id: initialManagerId, teamName: null } : null
  );
  const [editingId, setEditingId] = useState(initialManagerId === null);
  const [inputValue, setInputValue] = useState(
    initialManagerId !== null ? String(initialManagerId) : ""
  );
  const [inputError, setInputError] = useState<string | null>(null);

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

  return (
    <section
      aria-label={v5.idBarTitle}
      className="relative z-20 -mt-9 sm:-mt-10"
    >
      <Container>
        <div className="home-v7-id-bridge rounded-2xl p-4 sm:p-5">
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="h-4 w-1 shrink-0 rounded-full bg-pitch-strong"
                />
                <h2 className="home-display-title text-sm text-slate-900 sm:text-base">
                  {v5.idBarTitle}
                </h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                {v5.idBarSub}
              </p>
            </div>

            <div className="w-full lg:max-w-xl lg:shrink-0">
              {!editingId && savedManager ? (
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-end">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 sm:min-w-52">
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full bg-pitch-strong"
                      />
                      <span className="truncate font-bold text-slate-900">
                        {savedManager.teamName ?? `#${savedManager.id}`}
                      </span>
                      {savedManager.teamName ? (
                        <span
                          dir="ltr"
                          className="shrink-0 font-medium tabular-nums text-slate-500"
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
                      className="shrink-0 cursor-pointer text-xs font-semibold text-sky-strong hover:text-navy"
                    >
                      {v5.changeTeamBtn}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                    <button
                      type="button"
                      onClick={() => navigateWithId("planner")}
                      className="home-v5-cta group inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap sm:text-sm focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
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
                      className="home-v6-secondary-light inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl px-4 text-xs font-semibold whitespace-nowrap sm:text-sm focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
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
                    className="home-v6-id-input-light min-h-11 w-full rounded-xl px-3.5 text-sm font-medium placeholder:text-slate-400 focus:outline-none sm:flex-1"
                  />

                  <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                    <button
                      type="submit"
                      className="home-v5-cta group inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap sm:text-sm focus-visible:ring-2 focus-visible:ring-pitch focus-visible:outline-none"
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
                      className="home-v6-secondary-light inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl px-4 text-xs font-semibold whitespace-nowrap sm:text-sm focus-visible:ring-2 focus-visible:ring-navy focus-visible:outline-none"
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
          </div>
        </div>
      </Container>
    </section>
  );
}
