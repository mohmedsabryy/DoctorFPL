import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Container } from "@/components/container";
import { EmptyState } from "@/components/empty-state";
import { PlannerHub } from "@/components/planner/planner-hub";
import { ToolJsonLd } from "@/components/seo/tool-json-ld";
import { DoctorFplPageLoader } from "@/components/ui/doctor-fpl-loader";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { alternatesFor } from "@/i18n/metadata";
import { resolveUpcomingOpenGameweekId } from "@/lib/fdr-model";
import { isValidManagerId } from "@/lib/fpl-api";
import { LIVE_MANAGER_COOKIE } from "@/lib/live-tick-types";
import { isPlannerDraftStaleForGw } from "@/lib/planner-engine";
import type {
  PlannerDraftPayload,
  PlannerPriceSignalMap,
  SavedPlannerDraftDto,
} from "@/lib/planner-types";
import { hydratePlannerDataset } from "@/lib/planner-wire";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { syncGameweekFlagsInBackground } from "@/server/services/live-matchday";
import {
  getCompactPlannerDataset,
  listUserPlannerDrafts,
  loadManagerPlannerSeed,
} from "@/server/services/planner";
import { triggerPlayersBackgroundSync } from "@/server/services/players-sync";
import { loadPriceChangesBoard } from "@/server/services/price-changes";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function firstQueryParam(
  val: string | string[] | undefined
): string | null {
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
    title: dictionary.metadata.titles.planner,
    description: dictionary.metadata.descriptions.planner,
    alternates: alternatesFor("/planner", locale),
  };
}

async function PlannerStreamedContent({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const dictionary = getDictionary(locale);
  const [datasetRes, session, cookieStore, priceBoardRes, query] =
    await Promise.all([
      getCompactPlannerDataset(),
      getSession(),
      cookies(),
      loadPriceChangesBoard().catch(() => null),
      searchParams,
    ]);

  const rawRequestedId = firstQueryParam(query.id);
  const requestedManagerId =
    rawRequestedId !== null &&
    /^\d+$/.test(rawRequestedId) &&
    isValidManagerId(Number(rawRequestedId))
      ? Number(rawRequestedId)
      : null;

  if (datasetRes.meta.stale) {
    after(async () => {
      await Promise.all([
        syncGameweekFlagsInBackground(),
        triggerPlayersBackgroundSync(),
      ]);
    });
  }

  const wireDataset = datasetRes.data;
  const unavailable =
    wireDataset === null ||
    datasetRes.meta.source === "none" ||
    wireDataset.players.length === 0 ||
    wireDataset.gameweeks.length === 0;

  if (unavailable) {
    return (
      <div>
        <section className="bg-hero-arena border-b border-white/10 text-white">
          <Container className="py-4 md:py-6">
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white sm:text-3xl md:text-display">
              {dictionary.planner.title}
            </h1>
          </Container>
        </section>

        <Container className="py-6 md:py-8">
          <EmptyState
            title={dictionary.common.unavailableHeading}
            description={dictionary.common.unavailableBody}
          />
        </Container>
      </div>
    );
  }

  const baseGw = resolveUpcomingOpenGameweekId(wireDataset.gameweeks);

  let linkedManagerId: number | null = null;
  let initialServerDrafts: SavedPlannerDraftDto[] = [];
  let initialLinkedSeedPayload: PlannerDraftPayload | null = null;
  let initialLinkedTeamName: string | null = null;

  if (session?.user) {
    const [dbUser, savedDrafts] = await Promise.all([
      prisma.user.findUnique({
        where: { id: session.user.id },
        select: { fplManagerId: true },
      }),
      listUserPlannerDrafts(session.user.id, baseGw),
    ]);

    linkedManagerId = dbUser?.fplManagerId ?? null;
    initialServerDrafts = savedDrafts;

    // Fast non-blocking Redis check when user is linked and either has no saved
    // drafts yet OR their active saved draft predates the latest GW deadline.
    const activeServerDraft =
      initialServerDrafts.find((d) => d.isActive) ??
      initialServerDrafts[0] ??
      null;
    const staleActiveTargetId =
      activeServerDraft &&
      isPlannerDraftStaleForGw(activeServerDraft.payload, baseGw)
        ? (activeServerDraft.payload.sourceManagerId ?? linkedManagerId)
        : null;
    const prewarmManagerId =
      initialServerDrafts.length === 0 ? linkedManagerId : staleActiveTargetId;

    if (prewarmManagerId !== null) {
      const hydratedDataset = hydratePlannerDataset(wireDataset);
      const cachedSeed = await loadManagerPlannerSeed({
        managerId: prewarmManagerId,
        baseGw,
        dataset: hydratedDataset,
        origin: prewarmManagerId === linkedManagerId ? "linked" : "imported",
        cacheOnly: true,
      });
      if (cachedSeed.ok) {
        initialLinkedSeedPayload = cachedSeed.payload;
        initialLinkedTeamName = cachedSeed.seed.teamName || null;
      }
    }
  }

  // Explicit `?id=` bridge (from Homepage Hero) or guest cookie fallback
  if (
    requestedManagerId !== null &&
    initialLinkedSeedPayload === null
  ) {
    const hydratedDataset = hydratePlannerDataset(wireDataset);
    const requestedSeed = await loadManagerPlannerSeed({
      managerId: requestedManagerId,
      baseGw,
      dataset: hydratedDataset,
      origin: "imported",
      cacheOnly: true,
    });
    if (requestedSeed.ok) {
      initialLinkedSeedPayload = requestedSeed.payload;
      initialLinkedTeamName = requestedSeed.seed.teamName || null;
    }
  }

  // Guest Action Bridge support (e.g. clicking "Try in Planner" from `/ask` with a guest FPL ID):
  // hydrate from the site-wide `LIVE_MANAGER_COOKIE` so `/planner?askOut=...&askIn=...` works for guests too!
  if (initialServerDrafts.length === 0 && initialLinkedSeedPayload === null) {
    const cookieFplRaw = Number(cookieStore.get(LIVE_MANAGER_COOKIE)?.value ?? "");
    if (Number.isInteger(cookieFplRaw) && isValidManagerId(cookieFplRaw)) {
      const hydratedDataset = hydratePlannerDataset(wireDataset);
      const guestSeed = await loadManagerPlannerSeed({
        managerId: cookieFplRaw,
        baseGw,
        dataset: hydratedDataset,
        origin: "imported",
        cacheOnly: true,
      });
      if (guestSeed.ok) {
        initialLinkedSeedPayload = guestSeed.payload;
        initialLinkedTeamName = guestSeed.seed.teamName || null;
      }
    }
  }

  const priceSignalsById: PlannerPriceSignalMap = {};
  const priceBoardAsOf = priceBoardRes?.board.fetchedAtIso ?? null;
  for (const p of priceBoardRes?.board.players ?? []) {
    if (
      Math.abs(p.tonightLikelihood) >= 3 ||
      Math.abs(p.peakLikelihood) >= 3
    ) {
      priceSignalsById[p.id] = {
        webName: p.webName,
        tonightLikelihood: p.tonightLikelihood,
        ...(priceBoardAsOf && p.projections.length > 0
          ? {
              market: {
                asOf: priceBoardAsOf,
                cost: p.nowCost,
                nights: p.projections,
              },
            }
          : {}),
      };
    }
  }

  return (
    <PlannerHub
      wireDataset={wireDataset}
      baseGw={baseGw}
      locale={locale}
      isAuthenticated={Boolean(session?.user)}
      linkedManagerId={linkedManagerId}
      initialRequestedManagerId={requestedManagerId}
      initialServerDrafts={initialServerDrafts}
      initialLinkedSeedPayload={initialLinkedSeedPayload}
      initialLinkedTeamName={initialLinkedTeamName}
      priceSignalsById={priceSignalsById}
    />
  );
}

export default async function PlannerPage({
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
        path="/planner"
        name={dictionary.metadata.titles.planner}
        description={dictionary.metadata.descriptions.planner}
        breadcrumbName={dictionary.nav.planner}
      />
      <Suspense fallback={<DoctorFplPageLoader locale={locale} scene="planner" />}>
        <PlannerStreamedContent locale={locale} searchParams={searchParams} />
      </Suspense>
    </>
  );
}
