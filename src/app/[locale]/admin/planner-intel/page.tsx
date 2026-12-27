import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  AdminPlannerIntelPanel,
  type AdminIntelPlayerOption,
  type AdminIntelTeamOption,
} from "@/components/admin/admin-planner-intel-panel";
import type { AdminXminsOverrideDto } from "@/components/admin/admin-xmins-overrides-card";
import { Container } from "@/components/container";
import { DEFAULT_LOCALE, isLocale } from "@/i18n/config";
import { getDictionary } from "@/i18n/dictionaries";
import { resolveUpcomingOpenGameweekId } from "@/lib/fdr-model";
import { prisma } from "@/lib/prisma";
import { callOptimizerHealth } from "@/server/services/optimizer-client";
import { loadPlannerIntelConfig } from "@/server/services/planner-intel";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
  const dict = getDictionary(locale);
  return {
    title: `${dict.admin.plannerIntel.title} — ${dict.admin.metaTitle}`,
  };
}

export default async function AdminPlannerIntelPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: raw } = await params;
  if (!isLocale(raw)) notFound();

  const [config, gameweeks, teamRows, playerRows, xminsRows, optimizerHealth] =
    await Promise.all([
      loadPlannerIntelConfig(),
      prisma.gameweek.findMany({
        orderBy: { id: "asc" },
        select: {
          id: true,
          name: true,
          deadlineTime: true,
          finished: true,
          dataChecked: true,
          isCurrent: true,
          isNext: true,
        },
      }),
      prisma.team.findMany({
        orderBy: { shortName: "asc" },
        select: { id: true, code: true, shortName: true, name: true },
      }),
      prisma.player.findMany({
        orderBy: [{ totalPoints: "desc" }, { nowCost: "desc" }],
        select: {
          id: true,
          webName: true,
          webNameAr: true,
          status: true,
          teamId: true,
          team: { select: { shortName: true, code: true } },
          position: { select: { shortName: true } },
        },
      }),
      prisma.playerXminsOverride.findMany({
        orderBy: { updatedAt: "desc" },
      }),
      callOptimizerHealth(),
    ]);

  const initialXminsOverrides: AdminXminsOverrideDto[] = xminsRows.map((r) => ({
    id: r.id,
    playerId: r.playerId,
    gameweekId: r.gameweekId,
    overrideXmins: r.overrideXmins,
    rotationFlag:
      r.rotationFlag === "low" ||
      r.rotationFlag === "medium" ||
      r.rotationFlag === "high"
        ? r.rotationFlag
        : null,
    doctorNote: r.doctorNote,
    updatedBy: r.updatedBy,
    updatedAt: r.updatedAt.toISOString(),
  }));

  const openGwId = resolveUpcomingOpenGameweekId(
    gameweeks.map((g) => ({
      id: g.id,
      name: g.name,
      deadlineTime: g.deadlineTime.toISOString(),
      finished: g.finished,
      dataChecked: g.dataChecked,
      isCurrent: g.isCurrent,
      isNext: g.isNext,
    }))
  );

  const teams: AdminIntelTeamOption[] = teamRows;
  const players: AdminIntelPlayerOption[] = playerRows.map((p) => ({
    id: p.id,
    webName: p.webName,
    webNameAr: p.webNameAr,
    teamId: p.teamId,
    teamShort: p.team.shortName,
    teamCode: p.team.code,
    positionShort: p.position.shortName,
    status: p.status,
  }));

  return (
    <Container>
      <AdminPlannerIntelPanel
        openGwId={openGwId}
        players={players}
        teams={teams}
        initialOverrides={config.availabilityOverrides}
        initialProjected={config.projectedSchedule}
        initialMatchContexts={config.matchContexts}
        initialXminsOverrides={initialXminsOverrides}
        initialOptimizerHealth={optimizerHealth}
      />
    </Container>
  );
}
