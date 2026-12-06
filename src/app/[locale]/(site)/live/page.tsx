import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { LiveHub } from "@/components/live/live-hub";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { isValidManagerId } from "@/lib/fpl-api";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { triggerBackgroundLiveRefresh } from "@/server/services/live-matchday";
import {
  loadLiveManagerDashboard,
  triggerBackgroundFullCohortBuild,
} from "@/server/services/live-rank";

export const dynamic = "force-dynamic";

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

export default async function LiveRankPage({
  params,
  searchParams,
}: PageProps) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();
  const locale = raw;

  const [session, query] = await Promise.all([getSession(), searchParams]);

  let linkedManagerId: number | null = null;
  if (session?.user?.id) {
    const dbUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { fplManagerId: true },
    });
    linkedManagerId = dbUser?.fplManagerId ?? null;
  }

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

  const targetManagerId = requestedId ?? linkedManagerId;

  let initialData = null;
  if (targetManagerId !== null) {
    const loaded = await loadLiveManagerDashboard(targetManagerId, requestedGw);
    if (loaded.ok) {
      initialData = loaded.data;
      const activeGw = loaded.data.gameweekId;
      if (loaded.needsLiveRefresh || loaded.needsFullCohortBuild) {
        after(async () => {
          await Promise.allSettled([
            loaded.needsLiveRefresh
              ? triggerBackgroundLiveRefresh(activeGw)
              : Promise.resolve(),
            loaded.needsFullCohortBuild
              ? triggerBackgroundFullCohortBuild(activeGw)
              : Promise.resolve(),
          ]);
        });
      }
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
