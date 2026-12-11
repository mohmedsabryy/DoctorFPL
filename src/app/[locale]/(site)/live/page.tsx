import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { LiveHub } from "@/components/live/live-hub";
import { LivePageSkeleton } from "@/components/live/live-loading-skeleton";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { isValidManagerId } from "@/lib/fpl-api";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { triggerBackgroundLiveRefresh } from "@/server/services/live-matchday";
import {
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
  const [session, query] = await Promise.all([getSession(), searchParams]);

  const rawId = firstParam(query.id);
  const rawGw = firstParam(query.gw);

  const requestedId =
    rawId !== null && /^\d+$/.test(rawId) && isValidManagerId(Number(rawId))
      ? Number(rawId)
      : null;

  const requestedGw =
    rawGw !== null && /^\d+$/.test(rawGw) && Number(rawGw) > 0
      ? Number(rawGw)
      : null;

  const userId = session?.user?.id ?? null;

  let linkedManagerId: number | null = null;
  let loaded: Awaited<ReturnType<typeof loadLiveManagerDashboard>> | null = null;

  if (requestedId !== null) {
    // Parallelize viewer DB lookup with dashboard loading when `?id=` is already known
    const [linked, dash] = await Promise.all([
      userId ? resolveLinkedManagerId(userId) : Promise.resolve(null),
      loadLiveManagerDashboard(requestedId, requestedGw, {
        lean: true,
        deferColdSecondaryBuilds: true,
      }),
    ]);
    linkedManagerId = linked;
    loaded = dash;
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
  if (loaded?.ok) {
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

  return (
    <Suspense fallback={<LivePageSkeleton locale={locale} />}>
      <LiveRankStreamedContent locale={locale} searchParams={searchParams} />
    </Suspense>
  );
}
