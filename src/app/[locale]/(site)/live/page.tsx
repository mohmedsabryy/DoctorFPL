import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { LiveHub } from "@/components/live/live-hub";
import { LivePageSkeleton } from "@/components/live/live-loading-skeleton";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { triggerBackgroundLiveRefresh } from "@/server/services/live-matchday";
import {
  checkGameweekUpdatingState,
  loadLiveManagerDashboard,
  triggerBackgroundFullCohortBuild,
  triggerBackgroundNearBucketWarm,
  triggerBackgroundPopularTransfersWarm,
} from "@/server/services/live-rank";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstParam(val: string | string[] | undefined): string | null {
  if (typeof val === "string") return val.trim() || null;
  if (Array.isArray(val) && typeof val[0] === "string") {
    return val[0].trim() || null;
  }
  return null;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dictionary = getDictionary(locale);

  return {
    title: dictionary.live.metaTitle,
    description: dictionary.live.metaDescription,
    alternates: alternatesFor("/live", locale),
  };
}

async function resolveLinkedManagerId(userId: string): Promise<number | null> {
  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { fplManagerId: true },
  });
  return dbUser?.fplManagerId ?? null;
}

async function LiveRankStreamedContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, query, cookieStore] = await Promise.all([
    getSession(),
    searchParams,
    cookies(),
  ]);

  const rawId = firstParam(query.id);
  const rawGw = firstParam(query.gw);
  const rawCookieId = cookieStore.get(LIVE_MANAGER_COOKIE)?.value?.trim() ?? null;

  const requestedId =
    rawId !== null && /^\d+$/.test(rawId) && isValidManagerId(Number(rawId))
      ? Number(rawId)
      : null;

  const rememberedId =
    rawCookieId !== null &&
    /^\d+$/.test(rawCookieId) &&
    isValidManagerId(Number(rawCookieId))
      ? Number(rawCookieId)
      : null;

  const requestedGw =
    rawGw !== null && /^\d+$/.test(rawGw) && Number(rawGw) > 0
      ? Number(rawGw)
      : null;

  const userId = session?.user?.id ?? null;

  const gwUpdatingCheck = await checkGameweekUpdatingState(requestedGw);
  let linkedManagerId: number | null = null;
  let loaded: Awaited<ReturnType<typeof loadLiveManagerDashboard>> | null = null;
  let initialUpdatingGw: number | null =
    gwUpdatingCheck.isUpdating && gwUpdatingCheck.gameweekId !== null
      ? gwUpdatingCheck.gameweekId
      : null;

  const directTargetId = requestedId ?? rememberedId;

  if (initialUpdatingGw !== null) {
    // Post-deadline FPL maintenance: NEVER render old squads — only resolve viewer link state!
    linkedManagerId = userId ? await resolveLinkedManagerId(userId) : null;
  } else if (directTargetId !== null) {
    // Parallelize viewer DB lookup with dashboard loading when `?id=` or last-selected cookie is known
    const [linked, dash] = await Promise.all([
      userId ? resolveLinkedManagerId(userId) : Promise.resolve(null),
      loadLiveManagerDashboard(directTargetId, requestedGw, {
        lean: true,
        deferColdSecondaryBuilds: true,
      }),
    ]);
    linkedManagerId = linked;
    loaded = dash;

    // Defensive fallback: if a stale cookie ID no longer resolves on FPL, fall back to Profile ID
    if (
      requestedId === null &&
      !dash.ok &&
      dash.reason === "not_found" &&
      linkedManagerId !== null &&
      linkedManagerId !== directTargetId
    ) {
      loaded = await loadLiveManagerDashboard(linkedManagerId, requestedGw, {
        lean: true,
        deferColdSecondaryBuilds: true,
      });
    }
  } else if (userId) {
    linkedManagerId = await resolveLinkedManagerId(userId);
    if (linkedManagerId !== null) {
      loaded = await loadLiveManagerDashboard(linkedManagerId, requestedGw, {
        lean: true,
        deferColdSecondaryBuilds: true,
      });
    }
  }

  let initialData = null;
  if (loaded && !loaded.ok && loaded.reason === "gameweek_updating") {
    initialUpdatingGw = loaded.gameweekId;
  } else if (loaded?.ok) {
    initialData = loaded.data;
    const activeGw = loaded.data.gameweekId;
    if (
      loaded.needsLiveRefresh ||
      loaded.needsFullCohortBuild ||
      loaded.needsNightlyCohortRebuild ||
      loaded.needsPopularTransfersWarm ||
      loaded.pendingNearBucketWarm !== null
    ) {
      const nearWarm = loaded.pendingNearBucketWarm;
      after(async () => {
        await Promise.allSettled([
          loaded.needsLiveRefresh
            ? triggerBackgroundLiveRefresh(activeGw)
            : Promise.resolve(),
          loaded.needsFullCohortBuild || loaded.needsNightlyCohortRebuild
            ? triggerBackgroundFullCohortBuild(activeGw, {
                forceRebuild: loaded.needsNightlyCohortRebuild,
              })
            : Promise.resolve(),
          loaded.needsPopularTransfersWarm
            ? triggerBackgroundPopularTransfersWarm(activeGw)
            : Promise.resolve(),
          nearWarm ? triggerBackgroundNearBucketWarm(nearWarm) : Promise.resolve(),
        ]);
      });
    }
  }

  return (
    <LiveHub
      initialData={initialData}
      initialViewer={{
        isSignedIn: Boolean(session?.user),
        linkedManagerId,
      }}
      initialRequestedId={requestedId}
      initialRememberedId={rememberedId}
      initialUpdatingGw={initialUpdatingGw}
      locale={locale}
    />
  );
}

export default async function LiveRankPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;
  const dictionary = getDictionary(locale);

  return (
    <>
      <ToolJsonLd
        locale={locale}
        path="/live"
        name={dictionary.live.metaTitle}
        description={dictionary.live.metaDescription}
        breadcrumbName={dictionary.nav.live}
      />
      <Suspense fallback={<LivePageSkeleton locale={locale} />}>
        <LiveRankStreamedContent locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
